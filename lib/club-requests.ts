/**
 * Pré-inscription « Quel club veux-tu voir sur K-RÉ ? »
 *
 * Validation et normalisation partagées entre la route d'inscription, les
 * écrans manager et les tests. Aucune dépendance serveur : ce module est
 * pur.
 */

export const CLUB_REQUEST_LIMITS = {
  city: 80,
  club: 120,
  email: 254,
  // Garde-fou anti-abus : nombre maximum de demandes par adresse e-mail.
  perEmail: 10,
  // On n'affiche « X personnes ont demandé ce club » qu'à partir de ce seuil.
  publicCountThreshold: 5,
} as const;

const IGNORED_WORDS = new Set([
  "le", "la", "les", "l", "du", "de", "des", "the", "club",
]);

/**
 * Clé de regroupement : minuscules, sans accents ni ponctuation, sans
 * articles ni le mot « club ». « L'Arc », « le arc » et « ARC » donnent la
 * même clé. Deux écritures plus éloignées (« larc ») restent distinctes.
 */
export function normalizeKey(value: string) {
  const tokens = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((token) => token.length > 0 && !IGNORED_WORDS.has(token));

  return tokens.join("");
}

export function cleanText(value: unknown, max: number) {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(value: unknown) {
  return cleanText(value, CLUB_REQUEST_LIMITS.email).toLowerCase();
}

export function cleanSource(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const source = value.trim().toLowerCase();

  return /^[a-z0-9_-]{1,40}$/.test(source) ? source : null;
}

export type ClubRequestInput = {
  city: string;
  club: string;
  email: string;
  consent: boolean;
  source: string | null;
};

export type ClubRequestValidation =
  | { ok: true; value: ClubRequestInput & { cityKey: string; clubKey: string } }
  | { ok: false; error: string };

export function validateClubRequest(body: unknown): ClubRequestValidation {
  const input = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;

  const city = cleanText(input.city, CLUB_REQUEST_LIMITS.city);
  const club = cleanText(input.club, CLUB_REQUEST_LIMITS.club);
  const email = normalizeEmail(input.email);

  if (!city) {
    return { ok: false, error: "Indique ta ville." };
  }

  if (!club) {
    return { ok: false, error: "Indique le nom du club." };
  }

  if (!EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Entre une adresse e-mail valide." };
  }

  if (input.consent !== true) {
    return {
      ok: false,
      error:
        "Confirme que tu as 18 ans ou plus et que tu acceptes d'être prévenu par e-mail.",
    };
  }

  const cityKey = normalizeKey(city);
  const clubKey = normalizeKey(club);

  if (!cityKey || !clubKey) {
    return { ok: false, error: "Vérifie la ville et le nom du club." };
  }

  return {
    ok: true,
    value: {
      city,
      club,
      email,
      consent: true,
      source: cleanSource(input.source),
      cityKey,
      clubKey,
    },
  };
}

/** Protège un export CSV contre l'injection de formules (Excel, Sheets). */
export function csvCell(value: unknown) {
  let text = String(value ?? "");

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}
