/*
 * Évaluation d'un compte Stripe connecté.
 *
 * Module PUR : aucun réseau, aucune base de données, aucune variable
 * d'environnement. Il est donc testable seul et utilisable à la fois par
 * les routes serveur (callback OAuth, webhooks) et par l'affichage
 * (espace organisateur), à partir d'un instantané enregistré en base.
 *
 * Principe directeur : distinguer clairement
 *
 *   1. la CONNEXION d'un compte à un club — acceptée dans presque tous les
 *      cas, y compris quand Stripe n'a pas fini ses vérifications ;
 *   2. son ACTIVATION FINANCIÈRE — ce qui autorise réellement l'ouverture
 *      des ventes et les versements. Elle est refusée tant que Stripe
 *      n'a pas validé le compte, et cette exigence n'est PAS assouplie.
 *
 * Seules deux familles de restrictions subsistent dans la connexion :
 * celles qui rendraient l'opération dangereuse (compte de la plateforme
 * elle-même, mélange TEST/LIVE, compte rejeté par Stripe) et celles que
 * Stripe impose techniquement.
 */

// ---------------------------------------------------------------------
// Pays vers lesquels K-RÉ peut verser des fonds
// ---------------------------------------------------------------------

/*
 * Source : documentation Stripe Connect, « Cross-border transfers » :
 * les transferts transfrontaliers sur le solde de paiements sont pris en
 * charge entre les États-Unis, le Canada, le Royaume-Uni, l'EEE et la
 * Suisse. Hors de ces zones, la plateforme et le compte connecté doivent
 * se trouver dans la même région, sinon Stripe renvoie une erreur.
 *   https://docs.stripe.com/connect/separate-charges-and-transfers
 *
 * La plateforme K-RÉ est française et verse en euros (décision pilote).
 * Les États-Unis et le Canada, bien que pris en charge par Stripe, ne
 * sont volontairement pas inclus ici : ils supposent des conversions de
 * devises et une analyse juridique qui n'ont pas été faites. Les ajouter
 * est un changement d'une ligne dans cette liste, rien d'autre.
 */
export const SETTLEMENT_COUNTRIES: readonly string[] = [
  // Union européenne
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE",
  "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT",
  "RO", "SK", "SI", "ES", "SE",
  // Reste de l'Espace économique européen
  "IS", "LI", "NO",
  // Royaume-Uni et Suisse
  "GB", "CH",
];

export function isSettlementCountry(country: string | null | undefined) {
  return (
    typeof country === "string" &&
    SETTLEMENT_COUNTRIES.includes(country.toUpperCase())
  );
}

export function countryName(code: string | null | undefined) {
  if (!code) return "un pays inconnu";

  try {
    return (
      new Intl.DisplayNames(["fr"], { type: "region" }).of(
        code.toUpperCase()
      ) ?? code
    );
  } catch {
    return code;
  }
}

// ---------------------------------------------------------------------
// Instantané normalisé d'un compte Stripe
// ---------------------------------------------------------------------

export type StripeRequirements = {
  currentlyDue: string[];
  pastDue: string[];
  eventuallyDue: string[];
  pendingVerification: string[];
  disabledReason: string | null;
  currentDeadline: number | null;
  errorCodes: string[];
};

export type TransfersStatus = "active" | "inactive" | "pending" | null;

export type DashboardType = "full" | "express" | "none" | null;

export type StripeSnapshot = {
  id: string;
  country: string | null;
  defaultCurrency: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  dashboardType: DashboardType;
  transfersStatus: TransfersStatus;
  requirements: StripeRequirements;
};

type RequirementsLike = {
  currently_due?: unknown;
  past_due?: unknown;
  eventually_due?: unknown;
  pending_verification?: unknown;
  disabled_reason?: unknown;
  current_deadline?: unknown;
  errors?: unknown;
};

export type StripeAccountLike = {
  id?: unknown;
  country?: unknown;
  default_currency?: unknown;
  charges_enabled?: unknown;
  payouts_enabled?: unknown;
  details_submitted?: unknown;
  controller?: {
    stripe_dashboard?: { type?: unknown } | null;
  } | null;
  capabilities?: { transfers?: unknown } | null;
  requirements?: RequirementsLike | null;
};

const ACCOUNT_ID = /^acct_[A-Za-z0-9]+$/;

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function errorCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) =>
      item && typeof item === "object" && "code" in item
        ? (item as { code?: unknown }).code
        : null
    )
    .filter((code): code is string => typeof code === "string");
}

/*
 * Construit l'instantané à partir d'un objet Account de Stripe (ou d'un
 * objet partiel). Retourne null si l'identifiant est absent ou invalide :
 * on ne raisonne jamais sur un compte dont on n'est pas sûr de l'identité.
 */
export function snapshotFromStripeAccount(
  account: StripeAccountLike
): StripeSnapshot | null {
  if (typeof account.id !== "string" || !ACCOUNT_ID.test(account.id)) {
    return null;
  }

  const dashboard = account.controller?.stripe_dashboard?.type;
  const transfers = account.capabilities?.transfers;
  const requirements = account.requirements ?? {};

  return {
    id: account.id,
    country:
      typeof account.country === "string"
        ? account.country.toUpperCase()
        : null,
    defaultCurrency:
      typeof account.default_currency === "string"
        ? account.default_currency.toLowerCase()
        : null,
    chargesEnabled: account.charges_enabled === true,
    payoutsEnabled: account.payouts_enabled === true,
    detailsSubmitted: account.details_submitted === true,
    dashboardType:
      dashboard === "full" || dashboard === "express" || dashboard === "none"
        ? dashboard
        : null,
    transfersStatus:
      transfers === "active" ||
      transfers === "inactive" ||
      transfers === "pending"
        ? transfers
        : null,
    requirements: {
      currentlyDue: stringList(requirements.currently_due),
      pastDue: stringList(requirements.past_due),
      eventuallyDue: stringList(requirements.eventually_due),
      pendingVerification: stringList(requirements.pending_verification),
      disabledReason:
        typeof requirements.disabled_reason === "string"
          ? requirements.disabled_reason
          : null,
      currentDeadline:
        typeof requirements.current_deadline === "number"
          ? requirements.current_deadline
          : null,
      errorCodes: errorCodes(requirements.errors),
    },
  };
}

/*
 * Relit un instantané enregistré en base (colonne JSON). Les données
 * viennent de notre propre base mais restent traitées comme non fiables :
 * toute forme inattendue donne null plutôt qu'une supposition.
 */
export function parseStoredSnapshot(value: unknown): StripeSnapshot | null {
  if (!value || typeof value !== "object") return null;

  const raw = value as Record<string, unknown>;

  if (typeof raw.id !== "string" || !ACCOUNT_ID.test(raw.id)) return null;

  const requirements = (raw.requirements ?? {}) as Record<string, unknown>;

  const dashboard = raw.dashboardType;
  const transfers = raw.transfersStatus;

  return {
    id: raw.id,
    country: typeof raw.country === "string" ? raw.country : null,
    defaultCurrency:
      typeof raw.defaultCurrency === "string" ? raw.defaultCurrency : null,
    chargesEnabled: raw.chargesEnabled === true,
    payoutsEnabled: raw.payoutsEnabled === true,
    detailsSubmitted: raw.detailsSubmitted === true,
    dashboardType:
      dashboard === "full" || dashboard === "express" || dashboard === "none"
        ? dashboard
        : null,
    transfersStatus:
      transfers === "active" ||
      transfers === "inactive" ||
      transfers === "pending"
        ? transfers
        : null,
    requirements: {
      currentlyDue: stringList(requirements.currentlyDue),
      pastDue: stringList(requirements.pastDue),
      eventuallyDue: stringList(requirements.eventuallyDue),
      pendingVerification: stringList(requirements.pendingVerification),
      disabledReason:
        typeof requirements.disabledReason === "string"
          ? requirements.disabledReason
          : null,
      currentDeadline:
        typeof requirements.currentDeadline === "number"
          ? requirements.currentDeadline
          : null,
      errorCodes: stringList(requirements.errorCodes),
    },
  };
}

// ---------------------------------------------------------------------
// Libellés lisibles des informations demandées par Stripe
// ---------------------------------------------------------------------

export function describeRequirement(path: string): string {
  const p = path.toLowerCase();

  if (p === "external_account") {
    return "Compte bancaire (IBAN) pour recevoir vos versements";
  }

  if (p.startsWith("tos_acceptance")) {
    return "Acceptation des conditions d'utilisation de Stripe";
  }

  if (
    p.includes("verification.document") ||
    p.includes("verification.additional_document")
  ) {
    return "Pièce d'identité ou justificatif à fournir";
  }

  if (
    p.startsWith("company.tax_id") ||
    p.startsWith("company.vat_id") ||
    p.startsWith("company.registration_number")
  ) {
    return "Numéro d'identification de l'entreprise (SIREN, TVA)";
  }

  if (p.startsWith("company.")) {
    return "Informations sur l'entreprise";
  }

  if (p.startsWith("business_profile.")) {
    return "Description de l'activité (site web, secteur…)";
  }

  if (p.startsWith("business_type")) {
    return "Type d'activité (société, entrepreneur individuel…)";
  }

  if (p.startsWith("individual.") || p.startsWith("representative.")) {
    return "Informations sur le représentant légal";
  }

  if (
    p.startsWith("person_") ||
    p.startsWith("relationship.") ||
    p.startsWith("directors") ||
    p.startsWith("owners") ||
    p.startsWith("executives")
  ) {
    return "Informations sur un dirigeant ou un bénéficiaire effectif";
  }

  return "Informations complémentaires demandées par Stripe";
}

export function summarizeRequirements(paths: string[]): string[] {
  const labels: string[] = [];

  for (const path of paths) {
    const label = describeRequirement(path);

    if (!labels.includes(label)) labels.push(label);
  }

  return labels;
}

// ---------------------------------------------------------------------
// Problèmes (issues) et actions proposées
// ---------------------------------------------------------------------

export type FixKind =
  /** Reprendre l'inscription Stripe hébergée (compte créé par K-RÉ). */
  | "continue_onboarding"
  /** Ouvrir le tableau de bord Stripe du compte existant de l'organisateur. */
  | "open_stripe"
  /** Rien à faire : Stripe vérifie, on peut actualiser le statut. */
  | "refresh"
  /** Relier un autre compte Stripe existant. */
  | "switch_account"
  /** Créer un compte Stripe dédié à K-RÉ (parcours guidé). */
  | "create_dedicated_account"
  /** Écrire à K-RÉ. */
  | "contact_support"
  | "none";

export type IssueCode =
  | "scope_insufficient"
  | "mode_mismatch"
  | "platform_account"
  | "rejected"
  | "country_unsupported"
  | "information_overdue"
  | "information_required"
  | "verification_pending"
  | "details_not_submitted"
  | "transfers_pending"
  | "transfers_not_active"
  | "payouts_disabled"
  | "under_review"
  | "restricted"
  | "capability_request"
  | "platform_paused"
  | "awaiting_sync"
  | "currency_note";

export type Issue = {
  code: IssueCode;
  /** blocking : empêche l'activation financière. info : simple remarque. */
  severity: "blocking" | "info";
  /** temporary : se résout avec le temps ou une action. permanent : jamais. */
  permanence: "temporary" | "permanent";
  title: string;
  detail: string;
  /** Éléments précis à fournir (libellés lisibles), le cas échéant. */
  items: string[];
  fix: FixKind;
  /** Autres actions possibles, par ordre de pertinence. */
  alternatives: FixKind[];
};

function issue(
  base: Omit<Issue, "items" | "alternatives"> &
    Partial<Pick<Issue, "items" | "alternatives">>
): Issue {
  return { items: [], alternatives: [], ...base };
}

export type ConnectionType = "oauth" | "express" | null;

function ownFix(connectionType: ConnectionType): FixKind {
  return connectionType === "oauth" ? "open_stripe" : "continue_onboarding";
}

// ---------------------------------------------------------------------
// Les ventes sont-elles ouvertes pour ce club ?
// ---------------------------------------------------------------------

/*
 * Définition UNIQUE, identique à la règle appliquée par la base de
 * données dans create_full_payment_reservation : compte Stripe relié,
 * paiements activés, commission configurée par K-RÉ. L'interface s'en
 * sert pour informer ; c'est la base qui, au moment de réserver, décide.
 */
export function isClubSalesOpen(
  club:
    | {
        stripe_account_id?: string | null;
        stripe_charges_enabled?: boolean | null;
        commission_bps?: number | null;
      }
    | null
    | undefined
): boolean {
  return Boolean(
    club &&
      club.stripe_account_id &&
      club.stripe_charges_enabled === true &&
      club.commission_bps !== null &&
      club.commission_bps !== undefined
  );
}

// ---------------------------------------------------------------------
// 1. CONNEXION : peut-on rattacher ce compte au club ?
// ---------------------------------------------------------------------

export type ConnectionCheckInput = {
  accountId: string;
  platformAccountId: string | null;
  /** Mode (live/test) de l'objet renvoyé par Stripe pour cette connexion. */
  accountLivemode: boolean | null | undefined;
  /** Mode du serveur K-RÉ, déduit de STRIPE_SECRET_KEY. */
  serverMode: "live" | "test" | null;
  scope: string | null | undefined;
  snapshot: StripeSnapshot | null;
};

/*
 * Retourne null quand le compte peut être rattaché, sinon la raison.
 *
 * Volontairement ABSENTS ici (ils relèvent de l'activation financière,
 * jamais de la connexion) : pays, type de tableau de bord, charges,
 * versements, informations soumises, capacité de transferts.
 */
export function checkConnection(input: ConnectionCheckInput): Issue | null {
  if (input.scope !== "read_write") {
    return issue({
      code: "scope_insufficient",
      severity: "blocking",
      permanence: "temporary",
      title: "Autorisation incomplète",
      detail:
        "K-RÉ n'a pas reçu l'autorisation nécessaire pour gérer vos versements. Relancez la connexion et acceptez l'autorisation demandée par Stripe.",
      fix: "switch_account",
    });
  }

  const serverLive = input.serverMode === "live";
  const serverTest = input.serverMode === "test";

  if (
    (!serverLive && !serverTest) ||
    input.accountLivemode === null ||
    input.accountLivemode === undefined ||
    input.accountLivemode !== serverLive
  ) {
    return issue({
      code: "mode_mismatch",
      severity: "blocking",
      permanence: "temporary",
      title: "Réglage de la plateforme à corriger",
      detail:
        "La connexion n'a pas pu aboutir à cause d'un réglage de la plateforme K-RÉ (mode test ou réel), et non à cause de votre compte. K-RÉ en a été informé : réessayez dans un instant ou contactez-nous.",
      fix: "contact_support",
    });
  }

  if (
    input.platformAccountId !== null &&
    input.accountId === input.platformAccountId
  ) {
    return issue({
      code: "platform_account",
      severity: "blocking",
      permanence: "permanent",
      title: "Ce compte est celui de K-RÉ",
      detail:
        "Vous avez sélectionné le compte Stripe de K-RÉ lui-même. Choisissez le compte de votre établissement.",
      fix: "switch_account",
    });
  }

  const reason = input.snapshot?.requirements.disabledReason ?? null;

  if (reason !== null && reason.startsWith("rejected.")) {
    return issue({
      code: "rejected",
      severity: "blocking",
      permanence: "permanent",
      title: "Compte refusé par Stripe",
      detail:
        "Stripe a refusé ce compte et ne l'autorise pas à recevoir de paiements. Utilisez un autre compte Stripe ou contactez Stripe pour en connaître la raison.",
      fix: "switch_account",
      alternatives: ["create_dedicated_account", "contact_support"],
    });
  }

  return null;
}

// ---------------------------------------------------------------------
// 2. ACTIVATION FINANCIÈRE : que manque-t-il pour vendre et être payé ?
// ---------------------------------------------------------------------

export type Level =
  | "ready"
  | "pending"
  | "action_required"
  | "restricted"
  | "incompatible";

export type Assessment = {
  /** Vrai uniquement quand les ventes ET les versements sont possibles. */
  financiallyReady: boolean;
  level: Level;
  issues: Issue[];
  /** Action à mettre en avant dans l'interface. */
  primaryFix: FixKind;
};

export type AssessContext = {
  connectionType?: ConnectionType;
};

/*
 * Définition de « prêt financièrement ».
 *
 * - Compte relié via OAuth (compte Stripe existant de l'organisateur) :
 *   Stripe doit avoir activé la capacité de transferts, les paiements, les
 *   versements, et les informations doivent être soumises ; le pays doit
 *   être l'un de ceux vers lesquels K-RÉ peut verser ; le compte ne doit
 *   pas être rejeté. (Le type de tableau de bord n'est plus exigé.)
 * - Compte créé par K-RÉ (Express) : conditions historiques inchangées,
 *   paiements et versements activés par Stripe et compte non rejeté. La
 *   capacité de transferts est de toute façon revérifiée en direct auprès
 *   de Stripe juste avant chaque transfert d'argent.
 */
export function isFinanciallyReady(
  snapshot: StripeSnapshot,
  connectionType: ConnectionType
): boolean {
  const rejected =
    snapshot.requirements.disabledReason?.startsWith("rejected.") === true;

  if (rejected) return false;

  if (connectionType === "oauth") {
    return (
      snapshot.transfersStatus === "active" &&
      snapshot.chargesEnabled &&
      snapshot.payoutsEnabled &&
      snapshot.detailsSubmitted &&
      isSettlementCountry(snapshot.country)
    );
  }

  return snapshot.chargesEnabled && snapshot.payoutsEnabled;
}

export function assessAccount(
  snapshot: StripeSnapshot | null,
  context: AssessContext = {}
): Assessment {
  const connectionType = context.connectionType ?? null;
  const fix = ownFix(connectionType);

  if (!snapshot && connectionType !== "oauth") {
    // Compte créé par K-RÉ dont l'état n'a jamais été relu : le plus
    // probable est que l'organisateur n'ait pas terminé (ou même
    // commencé) l'inscription Stripe. On lui propose de la reprendre
    // exactement là où il s'était arrêté.
    return {
      financiallyReady: false,
      level: "action_required",
      primaryFix: "continue_onboarding",
      issues: [
        issue({
          code: "details_not_submitted",
          severity: "blocking",
          permanence: "temporary",
          title: "Inscription Stripe à terminer",
          detail:
            "Votre compte Stripe a été créé mais son inscription n'est pas terminée. Reprenez-la là où vous vous étiez arrêté(e) : les informations déjà saisies sont conservées.",
          fix: "continue_onboarding",
          alternatives: ["refresh"],
        }),
      ],
    };
  }

  if (!snapshot) {
    return {
      financiallyReady: false,
      level: "pending",
      primaryFix: "refresh",
      issues: [
        issue({
          code: "awaiting_sync",
          severity: "blocking",
          permanence: "temporary",
          title: "Synchronisation avec Stripe en cours",
          detail:
            "Votre compte est bien relié. K-RÉ attend la confirmation de Stripe pour afficher son état exact. Actualisez dans un instant.",
          fix: "refresh",
        }),
      ],
    };
  }

  const ready = isFinanciallyReady(snapshot, connectionType);
  const issues: Issue[] = [];
  const r = snapshot.requirements;
  const reason = r.disabledReason;

  // Remarque d'information : la devise du compte diffère de l'euro.
  const currencyNote =
    snapshot.defaultCurrency !== null && snapshot.defaultCurrency !== "eur"
      ? issue({
          code: "currency_note",
          severity: "info",
          permanence: "temporary",
          title: "Devise de votre compte",
          detail:
            "Les versements K-RÉ sont libellés en euros. Si la devise de votre compte est différente, Stripe pourra appliquer une conversion selon vos paramètres.",
          fix: "none",
        })
      : null;

  if (ready) {
    return {
      financiallyReady: true,
      level: "ready",
      primaryFix: "none",
      issues: currencyNote ? [currencyNote] : [],
    };
  }

  // ---- Problèmes définitifs ------------------------------------------

  if (reason !== null && reason.startsWith("rejected.")) {
    issues.push(
      issue({
        code: "rejected",
        severity: "blocking",
        permanence: "permanent",
        title: "Compte refusé par Stripe",
        detail:
          "Stripe a refusé ce compte et ne l'autorise pas à recevoir de paiements. Utilisez un autre compte Stripe ou contactez Stripe pour en connaître la raison.",
        fix: "switch_account",
        alternatives: ["create_dedicated_account", "contact_support"],
      })
    );
  }

  if (
    connectionType === "oauth" &&
    snapshot.country !== null &&
    !isSettlementCountry(snapshot.country)
  ) {
    issues.push(
      issue({
        code: "country_unsupported",
        severity: "blocking",
        permanence: "permanent",
        title: "Pays du compte non pris en charge",
        detail: `Votre compte Stripe est enregistré en ${countryName(
          snapshot.country
        )}. Stripe ne permet à K-RÉ de verser des fonds qu'à des comptes situés dans l'Espace économique européen, au Royaume-Uni ou en Suisse.`,
        fix: "switch_account",
        alternatives: ["create_dedicated_account", "contact_support"],
      })
    );
  }

  // ---- Restrictions décidées par Stripe ------------------------------

  if (reason === "under_review") {
    issues.push(
      issue({
        code: "under_review",
        severity: "blocking",
        permanence: "temporary",
        title: "Compte en cours d'examen par Stripe",
        detail:
          "Stripe examine actuellement ce compte. Aucune action n'est demandée de votre part pour l'instant ; Stripe vous contactera si une information est nécessaire.",
        fix: "refresh",
        alternatives: [fix],
      })
    );
  }

  if (reason === "listed") {
    issues.push(
      issue({
        code: "restricted",
        severity: "blocking",
        permanence: "temporary",
        title: "Vérifications complémentaires de Stripe",
        detail:
          "Stripe effectue des vérifications complémentaires sur ce compte. Rapprochez-vous de Stripe depuis votre tableau de bord pour connaître la suite.",
        fix: "open_stripe",
        alternatives: ["contact_support"],
      })
    );
  }

  if (reason === "platform_paused") {
    issues.push(
      issue({
        code: "platform_paused",
        severity: "blocking",
        permanence: "temporary",
        title: "Compte mis en pause",
        detail:
          "Ce compte a été mis en pause côté plateforme. Contactez K-RÉ pour en connaître la raison et le réactiver.",
        fix: "contact_support",
      })
    );
  }

  if (reason === "action_required.requested_capabilities") {
    issues.push(
      issue({
        code: "capability_request",
        severity: "blocking",
        permanence: "temporary",
        title: "Une validation est attendue de votre part",
        detail:
          "Stripe attend que vous acceptiez ou complétiez la demande d'activation de la réception de versements.",
        fix,
        alternatives: ["create_dedicated_account"],
      })
    );
  }

  if (reason === "other") {
    issues.push(
      issue({
        code: "restricted",
        severity: "blocking",
        permanence: "temporary",
        title: "Compte restreint par Stripe",
        detail:
          "Stripe a restreint ce compte sans en préciser le motif ici. Consultez votre tableau de bord Stripe ou contactez Stripe.",
        fix: "open_stripe",
        alternatives: ["contact_support"],
      })
    );
  }

  // ---- Informations à fournir ----------------------------------------

  if (r.pastDue.length > 0) {
    issues.push(
      issue({
        code: "information_overdue",
        severity: "blocking",
        permanence: "temporary",
        title: "Informations en retard à fournir à Stripe",
        detail:
          "Stripe a suspendu certaines fonctions du compte tant que ces informations ne sont pas fournies.",
        items: summarizeRequirements(r.pastDue),
        fix,
      })
    );
  }

  const stillDue = r.currentlyDue.filter((path) => !r.pastDue.includes(path));

  if (stillDue.length > 0) {
    issues.push(
      issue({
        code: "information_required",
        severity: "blocking",
        permanence: "temporary",
        title: "Informations à fournir à Stripe",
        detail:
          r.currentDeadline !== null
            ? `Stripe a besoin de ces éléments avant le ${new Intl.DateTimeFormat(
                "fr-FR",
                { dateStyle: "long", timeZone: "Europe/Paris" }
              ).format(new Date(r.currentDeadline * 1000))}.`
            : "Stripe a besoin de ces éléments pour activer votre compte.",
        items: summarizeRequirements(stillDue),
        fix,
      })
    );
  }

  const dueSomething = r.pastDue.length > 0 || stillDue.length > 0;

  if (r.pendingVerification.length > 0 && reason !== "under_review") {
    issues.push(
      issue({
        code: "verification_pending",
        severity: "blocking",
        permanence: "temporary",
        title: "Stripe vérifie vos informations",
        detail:
          "Vos informations ont bien été transmises et sont en cours de vérification. Aucune action n'est nécessaire : votre statut se mettra à jour automatiquement.",
        items: summarizeRequirements(r.pendingVerification),
        fix: "refresh",
      })
    );
  }

  // ---- Constats généraux quand rien de précis n'est annoncé ----------

  if (!snapshot.detailsSubmitted && !dueSomething) {
    issues.push(
      issue({
        code: "details_not_submitted",
        severity: "blocking",
        permanence: "temporary",
        title: "Inscription Stripe non terminée",
        detail:
          "Vous n'avez pas encore terminé l'inscription de votre compte Stripe.",
        fix,
      })
    );
  }

  const transfersOk = snapshot.transfersStatus === "active";

  if (
    connectionType === "oauth" &&
    !transfersOk &&
    !dueSomething &&
    r.pendingVerification.length === 0 &&
    reason === null
  ) {
    if (snapshot.transfersStatus === "pending") {
      issues.push(
        issue({
          code: "transfers_pending",
          severity: "blocking",
          permanence: "temporary",
          title: "Activation des versements en cours",
          detail:
            "Stripe est en train d'activer la réception des versements de K-RÉ sur votre compte. Aucune action n'est nécessaire.",
          fix: "refresh",
        })
      );
    } else {
      issues.push(
        issue({
          code: "transfers_not_active",
          severity: "blocking",
          permanence: "temporary",
          title: "Ce compte ne peut pas encore recevoir les versements K-RÉ",
          detail:
            "Votre compte Stripe n'est pas configuré pour recevoir des versements d'une plateforme comme K-RÉ. Le plus simple est de créer un compte dédié K-RÉ : c'est rapide et votre compte actuel reste inchangé.",
          fix: "create_dedicated_account",
          alternatives: ["open_stripe", "contact_support"],
        })
      );
    }
  }

  if (
    !snapshot.payoutsEnabled &&
    !dueSomething &&
    r.pendingVerification.length === 0 &&
    reason === null &&
    snapshot.detailsSubmitted &&
    !issues.some((i) => i.severity === "blocking")
  ) {
    issues.push(
      issue({
        code: "payouts_disabled",
        severity: "blocking",
        permanence: "temporary",
        title: "Versements bancaires non activés",
        detail:
          "Stripe n'a pas encore activé les versements vers votre compte bancaire. Vérifiez que votre IBAN est bien renseigné.",
        fix,
      })
    );
  }

  // Aucune explication précise mais le compte n'est pas prêt : on le dit
  // franchement plutôt que de laisser l'organisateur sans information.
  if (!issues.some((i) => i.severity === "blocking")) {
    issues.push(
      issue({
        code: "verification_pending",
        severity: "blocking",
        permanence: "temporary",
        title: "Activation en cours chez Stripe",
        detail:
          "Stripe n'a pas encore activé tous les services de ce compte. Actualisez dans un instant ; si cela persiste, ouvrez votre tableau de bord Stripe.",
        fix: "refresh",
        alternatives: [fix],
      })
    );
  }

  if (currencyNote) issues.push(currencyNote);

  const blocking = issues.filter((i) => i.severity === "blocking");
  const permanent = blocking.some((i) => i.permanence === "permanent");
  const restricted = blocking.some(
    (i) =>
      i.code === "under_review" ||
      i.code === "restricted" ||
      i.code === "platform_paused"
  );
  const actionRequired = blocking.some(
    (i) =>
      i.code === "information_overdue" ||
      i.code === "information_required" ||
      i.code === "details_not_submitted" ||
      i.code === "capability_request" ||
      i.code === "transfers_not_active" ||
      i.code === "payouts_disabled"
  );

  const level: Level = permanent
    ? "incompatible"
    : restricted
      ? "restricted"
      : actionRequired
        ? "action_required"
        : "pending";

  return {
    financiallyReady: false,
    level,
    issues,
    primaryFix: blocking[0]?.fix ?? "refresh",
  };
}
