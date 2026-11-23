import { NextResponse } from "next/server";

import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getAdminAccess, canManageClub } from "@/lib/admin-access";
import {
  isStripeOAuthEnabled,
  hashOAuthState,
  exchangeStripeOAuthCode,
} from "@/lib/stripe-oauth";
import { getServerStripeMode } from "@/lib/stripe-mode";
import {
  checkConnection,
  isFinanciallyReady,
  snapshotFromStripeAccount,
  type IssueCode,
} from "@/lib/stripe-account-status";

import { checkStripeOAuthEligibility } from "@/lib/stripe-oauth-eligibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function finish(status: string) {
  const redirectUri = process.env.STRIPE_CONNECT_REDIRECT_URI;

  if (!redirectUri) {
    return NextResponse.json(
      { error: "Configuration OAuth indisponible." },
      { status: 503 }
    );
  }

  const url = new URL("/admin", redirectUri);
  url.searchParams.set("stripe_oauth", status);

  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
}

/*
 * Code de retour affiché à l'organisateur pour chaque motif de refus de
 * connexion. Un code par motif : l'écran peut ainsi expliquer
 * précisément ce qui s'est passé et ce qu'il peut faire.
 */
const CONNECTION_STATUS: Partial<Record<IssueCode, string>> = {
  scope_insufficient: "scope_insufficient",
  mode_mismatch: "platform_config",
  platform_account: "platform_account",
  rejected: "rejected",
};

export async function GET(request: Request) {
  try {
    if (!isStripeOAuthEnabled()) {
      return finish("disabled");
    }

    const params = new URL(request.url).searchParams;
    const state = params.get("state");
    const code = params.get("code");

    if (!state || !/^[a-f0-9]{64}$/.test(state)) {
      return finish("invalid_state");
    }

    const access = await getAdminAccess();

    if (!access) {
      return finish("unauthorized");
    }

    const { data: authorization, error: stateError } =
      await supabaseAdmin
        .rpc("consume_stripe_oauth_state", {
          p_state_hash: hashOAuthState(state),
          p_user_id: access.userId,
        })
        .maybeSingle();

    if (stateError) throw stateError;

    if (!authorization) {
      return finish("invalid_state");
    }

    if (
      typeof authorization !== "object" ||
      authorization === null ||
      !("club_id" in authorization) ||
      typeof authorization.club_id !== "string"
    ) {
      return finish("invalid_state");
    }

    if (
      !("id" in authorization) ||
      typeof authorization.id !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        authorization.id
      )
    ) {
      return finish("invalid_state");
    }

    const stateId = authorization.id;
    const clubId = authorization.club_id;

    if (!canManageClub(access, clubId)) {
      return finish("unauthorized");
    }

    if (params.has("error") || !code) {
      return finish("cancelled");
    }

    if (
      !("expected_account_id" in authorization) ||
      (
        authorization.expected_account_id !== null &&
        typeof authorization.expected_account_id !== "string"
      )
    ) {
      return finish("invalid_state");
    }

    const expectedAccountId = authorization.expected_account_id;

    const eligibility = await checkStripeOAuthEligibility(clubId);

    if (!eligibility.allowed) {
      return finish("not_eligible");
    }

    if (eligibility.accountId !== expectedAccountId) {
      return finish("account_changed");
    }

    const result = await exchangeStripeOAuthCode(code);

    if (
      "reconnect" in eligibility &&
      eligibility.reconnect &&
      result.stripeAccountId !== expectedAccountId
    ) {
      return finish("wrong_account");
    }

    const serverMode = getServerStripeMode();

    /*
     * Contrôles qui ne nécessitent aucun appel Stripe : autorisation
     * accordée et cohérence TEST / LIVE. Ils passent AVANT toute lecture
     * du compte.
     */
    const early = checkConnection({
      accountId: result.stripeAccountId,
      platformAccountId: null,
      accountLivemode: result.livemode,
      serverMode,
      scope: result.scope,
      snapshot: null,
    });

    if (early) {
      console.warn("Stripe OAuth: connexion refusee", {
        clubId,
        accountId: result.stripeAccountId,
        reason: early.code,
      });

      return finish(CONNECTION_STATUS[early.code] ?? "failed");
    }

    const account = await stripe.accounts.retrieve(
      result.stripeAccountId
    );

    const platformAccount = await stripe.accounts.retrieve(null);

    const snapshot = snapshotFromStripeAccount(account);

    if (!snapshot) {
      console.error("Stripe OAuth: compte illisible", { clubId });
      return finish("failed");
    }

    /*
     * Seuls restent bloquants : le compte de la plateforme elle-même et
     * un compte rejeté par Stripe. Pays, type de compte, informations
     * soumises, paiements, versements, capacité de transferts ne
     * bloquent PLUS la connexion : ils déterminent seulement si les
     * ventes peuvent s'ouvrir (voir isFinanciallyReady).
     */
    const blocked = checkConnection({
      accountId: result.stripeAccountId,
      platformAccountId: platformAccount.id,
      accountLivemode: result.livemode,
      serverMode,
      scope: result.scope,
      snapshot,
    });

    if (blocked) {
      console.warn("Stripe OAuth: connexion refusee", {
        clubId,
        accountId: result.stripeAccountId,
        reason: blocked.code,
      });

      return finish(CONNECTION_STATUS[blocked.code] ?? "failed");
    }

    // Nouvelle verification juste avant l'association.
    const finalEligibility = await checkStripeOAuthEligibility(clubId);

    if (
      !finalEligibility.allowed ||
      finalEligibility.accountId !== expectedAccountId
    ) {
      return finish("account_changed");
    }

    const ready = isFinanciallyReady(snapshot, "oauth");

    const { error: linkError } = await supabaseAdmin.rpc(
      "link_club_stripe_oauth_account_v2",
      {
        p_club_id: clubId,
        p_user_id: access.userId,
        p_expected_account_id: expectedAccountId,
        p_stripe_account_id: snapshot.id,
        p_state_id: stateId,
        p_ready: ready,
        p_details_submitted: snapshot.detailsSubmitted,
        p_snapshot: snapshot,
      }
    );

    if (linkError) {
      if (linkError.code === "23505") {
        return finish("account_in_use");
      }

      if (linkError.code === "42501") {
        return finish("unauthorized");
      }

      if (linkError.code === "55000") {
        return finish("account_changed");
      }

      throw linkError;
    }

    // Compte relié. « success » = prêt à vendre ; « connected_pending »
    // = relié mais Stripe n'a pas fini de le valider (le détail de ce
    // qui reste à faire est affiché dans l'espace organisateur).
    return finish(ready ? "success" : "connected_pending");

  } catch {
    console.error("Stripe OAuth: echec du callback.");
    return finish("failed");
  }
}
