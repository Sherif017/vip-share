import "server-only";

import { stripe } from "@/lib/stripe";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  SETTLEMENT_COUNTRIES,
  assessAccount,
  isFinanciallyReady,
  snapshotFromStripeAccount,
  type Assessment,
  type ConnectionType,
} from "@/lib/stripe-account-status";

/**
 * Stripe Connect — création de compte et onboarding hébergé.
 *
 * Architecture retenue : `controller` (API Accounts actuelle, pas
 * l'ancien raccourci `type: 'express'`), avec K-RÉ (l'"application")
 * payeur des frais Stripe et responsable des litiges — équivalent
 * fonctionnel à un compte Express, dashboard Stripe simplifié pour le
 * club. Vérifié dans la documentation Stripe actuelle avant écriture de
 * ce fichier (Accounts API, paramètre `controller`).
 *
 * `on_behalf_of` : volontairement PAS utilisé sur la Checkout Session au
 * moment du paiement dans ce chantier — see confirmFullPaymentCheckout /
 * full-payment-checkout.ts pour la justification. Ce choix est isolé ici
 * et documenté pour rester ajustable sans réécrire tout le système,
 * conformément à la consigne : la question juridique (club vs K-RÉ comme
 * "business of record") n'est pas tranchée dans ce chantier.
 *
 * Connexion et activation financière sont deux choses distinctes : un
 * compte peut être relié à un club avant que Stripe ne l'ait validé. Les
 * drapeaux stripe_charges_enabled / stripe_payouts_enabled, seuls lus par
 * les garde-fous financiers, ne passent à vrai qu'une fois le compte
 * réellement opérationnel (voir lib/stripe-account-status.ts).
 */

const CONNECT_ACCOUNT_TYPE_DOC =
  "https://docs.stripe.com/api/accounts/create";

export class StripeConnectInputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "StripeConnectInputError";
    this.status = status;
  }
}

function resolveCountry(country: string | null | undefined) {
  // Valeur absente ou vide : France, le pays par défaut.
  const value = (country ?? "").trim().toUpperCase() || "FR";

  if (!SETTLEMENT_COUNTRIES.includes(value)) {
    throw new StripeConnectInputError(
      "Ce pays n'est pas pris en charge pour recevoir des versements K-RÉ."
    );
  }

  return value;
}

export async function ensureClubStripeAccount(
  clubId: string,
  options: { country?: string | null; email?: string | null } = {}
) {
  const { data: club, error } = await supabaseAdmin
    .from("clubs")
    .select("id, name, stripe_account_id")
    .eq("id", clubId)
    .maybeSingle();

  if (error) throw error;
  if (!club) throw new Error("Club introuvable.");

  if (club.stripe_account_id) {
    return club.stripe_account_id;
  }

  const country = resolveCountry(options.country);

  const account = await stripe.accounts.create({
    country,
    // Évite à l'organisateur de ressaisir un email déjà connu de K-RÉ.
    ...(options.email ? { email: options.email } : {}),
    controller: {
      fees: { payer: "application" },
      losses: { payments: "application" },
      stripe_dashboard: { type: "express" },
    },
    business_profile: {
      name: club.name ?? undefined,
      mcc: "5813", // Drinking places (bars, discotheques) — code MCC standard le plus proche de l'activité club/nightlife.
    },
  });

  const { error: updateError } = await supabaseAdmin
    .from("clubs")
    .update({
      stripe_account_id: account.id,
      stripe_onboarding_status: "pending",
      stripe_account_updated_at: new Date().toISOString(),
    })
    .eq("id", clubId)
    .is("stripe_account_id", null); // évite d'écraser un id créé entre-temps par une requête concurrente

  if (updateError) throw updateError;

  // Toujours retourner le compte reellement associe au club,
  // meme si une autre demande a gagne la course.
  const { data: linkedClub, error: linkedError } =
    await supabaseAdmin
      .from("clubs")
      .select("stripe_account_id")
      .eq("id", clubId)
      .single();

  if (linkedError) throw linkedError;

  if (!linkedClub?.stripe_account_id) {
    throw new Error("Association Stripe introuvable.");
  }

  return linkedClub.stripe_account_id;
}

export async function createOnboardingLink(params: {
  stripeAccountId: string;
  returnUrl: string;
  refreshUrl: string;
}) {
  const link = await stripe.accountLinks.create({
    account: params.stripeAccountId,
    type: "account_onboarding",
    return_url: params.returnUrl,
    refresh_url: params.refreshUrl,
  });

  return link.url;
}

/**
 * Relit l'état réel d'un compte connecté directement depuis Stripe (pas
 * depuis notre cache DB) — utilisé pour resynchroniser après retour
 * d'onboarding, en complément du webhook account.updated qui reste la
 * source de vérité principale et peut arriver avant ou après le retour
 * navigateur.
 */
export async function syncClubStripeAccountStatus(stripeAccountId: string) {
  const account = await stripe.accounts.retrieve(stripeAccountId);
  return applyStripeAccountSnapshot(account);
}

export async function applyStripeAccountSnapshot(account: {
  id: string;
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  details_submitted?: boolean | null;
}) {
  const { data: club, error: clubError } = await supabaseAdmin
    .from("clubs")
    .select("id, stripe_connection_type, stripe_oauth_revoked_at, stripe_oauth_connected_at")
    .eq("stripe_account_id", account.id)
    .maybeSingle();

  if (clubError) throw clubError;

  if (!club || club.stripe_oauth_revoked_at) {
    return null;
  }

  // Pour un compte OAuth, on ne se fie jamais à l'objet reçu (il peut
  // provenir d'un ancien événement) : on relit l'état courant chez Stripe.
  const source =
    club.stripe_connection_type === "oauth"
      ? await stripe.accounts.retrieve(account.id)
      : account;

  const snapshot = snapshotFromStripeAccount(source);

  if (!snapshot) {
    throw new Error("Compte Stripe illisible : synchronisation annulée.");
  }

  const connectionType: ConnectionType =
    club.stripe_connection_type === "oauth" ? "oauth" : null;

  const ready = isFinanciallyReady(snapshot, connectionType);

  /*
   * Drapeaux lus par tous les garde-fous financiers :
   *  - compte OAuth : « prêt » composite (transferts actifs, paiements,
   *    versements, informations soumises, pays pris en charge) ;
   *  - compte créé par K-RÉ : drapeaux Stripe tels quels (règle
   *    historique inchangée), sauf compte rejeté.
   * Jamais vrais tant que Stripe n'a pas validé le compte.
   */
  const rejected =
    snapshot.requirements.disabledReason?.startsWith("rejected.") === true;

  const chargesEnabled =
    connectionType === "oauth"
      ? ready
      : snapshot.chargesEnabled && !rejected;

  const payoutsEnabled =
    connectionType === "oauth"
      ? ready
      : snapshot.payoutsEnabled && !rejected;

  const onboardingStatus = chargesEnabled ? "complete" : "pending";

  const updateQuery = supabaseAdmin
    .from("clubs")
    .update({
      stripe_charges_enabled: chargesEnabled,
      stripe_payouts_enabled: payoutsEnabled,
      stripe_details_submitted: snapshot.detailsSubmitted,
      stripe_onboarding_status: onboardingStatus,
      stripe_account_snapshot: snapshot,
      stripe_account_updated_at: new Date().toISOString(),
    })
    .eq("id", club.id)
    .eq("stripe_account_id", account.id)
    .is("stripe_oauth_revoked_at", null);

  if (club.stripe_connection_type === null) {
    updateQuery.is("stripe_connection_type", null);
  } else {
    updateQuery.eq(
      "stripe_connection_type",
      club.stripe_connection_type
    );
  }

  if (club.stripe_oauth_connected_at === null) {
    updateQuery.is("stripe_oauth_connected_at", null);
  } else {
    updateQuery.eq(
      "stripe_oauth_connected_at",
      club.stripe_oauth_connected_at
    );
  }

  const { data, error } = await updateQuery
    .select("id, name")
    .maybeSingle();

  if (error) throw error;

  // Aucun club trouvé pour ce compte : ne jamais écrire "au hasard" sur
  // un autre club. On journalise et on s'arrête, exactement comme demandé
  // ("incapable de modifier le mauvais club").
  if (!data) {
    console.error("Stripe Connect: compte sans club correspondant", {
      stripeAccountId: account.id,
    });
  }

  return data;
}

/**
 * Actualisation à la demande de l'organisateur : relit le compte chez
 * Stripe, met la base à jour et retourne le diagnostic à jour. Ne modifie
 * jamais l'association d'un compte, seulement son état.
 */
export async function refreshClubStripeStatus(
  clubId: string
): Promise<{ assessment: Assessment | null; connected: boolean }> {
  const { data: club, error } = await supabaseAdmin
    .from("clubs")
    .select("stripe_account_id, stripe_connection_type, stripe_oauth_revoked_at")
    .eq("id", clubId)
    .maybeSingle();

  if (error) throw error;
  if (!club?.stripe_account_id) {
    return { assessment: null, connected: false };
  }

  if (club.stripe_oauth_revoked_at) {
    return { assessment: null, connected: true };
  }

  const account = await stripe.accounts.retrieve(club.stripe_account_id);

  await applyStripeAccountSnapshot(account);

  const connectionType: ConnectionType =
    club.stripe_connection_type === "oauth" ? "oauth" : null;

  return {
    assessment: assessAccount(snapshotFromStripeAccount(account), {
      connectionType,
    }),
    connected: true,
  };
}

/**
 * Repart de zéro : détache le compte Stripe du club tant qu'aucun argent
 * n'est en jeu. La base refuse l'opération (historique financier, compte
 * déjà opérationnel) ; l'erreur est traduite en raison exploitable.
 */
export async function resetClubStripeConnection(
  clubId: string,
  userId: string
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { error } = await supabaseAdmin.rpc(
    "reset_club_stripe_connection",
    { p_club_id: clubId, p_user_id: userId }
  );

  if (!error) return { ok: true };

  if (error.code === "55000") {
    return {
      ok: false,
      reason: /historique/i.test(error.message)
        ? "financial_history"
        : "already_active",
    };
  }

  if (error.code === "42501") {
    return { ok: false, reason: "unauthorized" };
  }

  throw error;
}

export { CONNECT_ACCOUNT_TYPE_DOC };
