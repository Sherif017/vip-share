import "server-only";

import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-admin";

/*
 * Un club peut-il (re)relier un compte Stripe existant ?
 *
 * Règle de fond : on peut changer de compte tant qu'AUCUN argent n'est en
 * jeu et que le compte actuel n'est pas déjà opérationnel. Concrètement :
 *
 *   - compte OAuth révoqué            : reconnexion du même compte (même
 *                                       avec un historique financier) ;
 *   - compte OAuth ou Express encore
 *     en cours de validation          : remplaçable, tant qu'aucun
 *                                       paiement n'a jamais été tenté ;
 *   - compte déjà opérationnel        : jamais remplaçable ici ;
 *   - historique financier            : jamais remplaçable ici (un
 *                                       transfert ou un remboursement
 *                                       pourrait viser l'ancien compte).
 *
 * Ces règles sont dupliquées volontairement dans la fonction SQL
 * link_club_stripe_oauth_account_v2, qui les revérifie sous verrou : cette
 * fonction-ci sert à répondre tôt et clairement, la base reste l'arbitre.
 */

export type EligibilityReason =
  | "club_not_found"
  | "already_active"
  | "financial_history"
  | "account_not_replaceable";

export async function checkStripeOAuthEligibility(clubId: string) {
  const { data: club, error } = await supabaseAdmin
    .from("clubs")
    .select(`
      id,
      stripe_account_id,
      stripe_charges_enabled,
      stripe_payouts_enabled,
      stripe_details_submitted,
      stripe_onboarding_status,
      stripe_connection_type,
      stripe_oauth_revoked_at
    `)
    .eq("id", clubId)
    .maybeSingle();

  if (error) throw error;

  if (!club) {
    return {
      allowed: false,
      reason: "club_not_found" as EligibilityReason,
      accountId: null,
    };
  }

  const accountId = club.stripe_account_id as string | null;

  if (club.stripe_connection_type === "oauth") {
    // État incohérent (connexion OAuth sans compte associé) : on refuse
    // par prudence plutôt que de deviner ce qu'il faut faire.
    if (!accountId) {
      return {
        allowed: false,
        reason: "already_active" as EligibilityReason,
        accountId: null,
        reconnect: false,
      };
    }

    // Reconnexion après révocation : le même compte, historique ou non.
    if (club.stripe_oauth_revoked_at) {
      return {
        allowed: true,
        reason: null,
        accountId,
        reconnect: true,
      };
    }
  }

  // Un compte déjà opérationnel n'est jamais remplacé ici.
  if (
    club.stripe_charges_enabled ||
    club.stripe_payouts_enabled ||
    club.stripe_onboarding_status === "complete"
  ) {
    return {
      allowed: false,
      reason: "already_active" as EligibilityReason,
      accountId,
      reconnect: false,
    };
  }

  const { count, error: transactionError } =
    await supabaseAdmin
      .from("payment_transactions")
      .select("id", { count: "exact", head: true })
      .eq("club_id", clubId);

  if (transactionError) throw transactionError;

  if (count !== 0) {
    return {
      allowed: false,
      reason: "financial_history" as EligibilityReason,
      accountId,
      reconnect: false,
    };
  }

  // Compte créé par K-RÉ (Express) : on vérifie chez Stripe qu'il n'est
  // pas déjà opérationnel et qu'il s'agit bien d'un compte que K-RÉ a créé.
  if (accountId && club.stripe_connection_type !== "oauth") {
    const account = await stripe.accounts.retrieve(accountId);

    if (
      account.controller?.stripe_dashboard?.type !== "express" ||
      account.charges_enabled ||
      account.payouts_enabled
    ) {
      return {
        allowed: false,
        reason: "account_not_replaceable" as EligibilityReason,
        accountId,
        reconnect: false,
      };
    }
  }

  return {
    allowed: true,
    reason: null,
    accountId,
    reconnect: false,
  };
}
