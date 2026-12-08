/**
 * Single source of truth for what K-RÉ tells customers about tables that
 * are not full. Used by the home page, event page, checkout, confirmation
 * page and the confirmation email, so the wording is identical everywhere.
 *
 * The terms page (app/terms/page.tsx, sections 5 and 7) must stay consistent
 * with this copy. Refund wording matches the live rule: the VIP price is
 * refunded, the service fee is not (lib/full-payment-refund.ts).
 */

export const TABLE_NOT_FULL_ANCHOR = "/terms#table-non-complete";

export const TABLE_NOT_FULL_TITLE = "Si la table n'est pas pleine";

export const TABLE_NOT_FULL_INTRO =
  "Les tables sont partagées. À l'approche de la soirée, si la table n'est pas complète, l'organisateur décide de la suite. Il peut la maintenir, te proposer une fusion avec une autre table, ou te demander un complément.";

export const TABLE_NOT_FULL_OPTIONS = [
  {
    title: "Table maintenue",
    text: "La soirée a lieu comme prévu, avec les participants déjà réservés.",
  },
  {
    title: "Fusion de tables",
    text: "Ta table est regroupée avec une autre pour être complète.",
  },
  {
    title: "Complément",
    text: "Un complément de prix peut être demandé pour maintenir la table.",
  },
] as const;

export const TABLE_NOT_FULL_OUTCOME =
  "Tu es prévenu par e-mail et dans « Mes réservations », puis tu choisis : accepter, ou être remboursé du prix de ta place.";

export const TABLE_NOT_FULL_SHORT =
  "Si la table n'est pas pleine, l'organisateur peut te proposer une alternative. Tu pourras l'accepter ou être remboursé du prix de ta place.";
