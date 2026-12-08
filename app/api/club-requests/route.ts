import { NextResponse } from "next/server";

import {
  CLUB_REQUEST_LIMITS,
  validateClubRequest,
} from "@/lib/club-requests";
import { supabaseAdmin } from "@/lib/supabase-admin";

/**
 * Pré-inscription publique : « Quel club veux-tu voir sur K-RÉ ? ».
 *
 * Ne renvoie jamais l'adresse e-mail, ni si elle était déjà inscrite.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  // Champ piège : invisible pour une personne, rempli par les robots.
  // On répond comme si tout allait bien, sans rien enregistrer.
  if (
    body &&
    typeof body === "object" &&
    typeof (body as Record<string, unknown>).website === "string" &&
    (body as Record<string, unknown>).website !== ""
  ) {
    return NextResponse.json({ ok: true, demandCount: null });
  }

  const validation = validateClubRequest(body);

  if (!validation.ok) {
    return NextResponse.json({ ok: false, error: validation.error }, { status: 400 });
  }

  const { value } = validation;

  const existing = await supabaseAdmin
    .from("club_requests")
    .select("id", { count: "exact", head: true })
    .eq("email", value.email);

  if (existing.error) {
    console.error("club_requests : lecture impossible", existing.error.code);
    return NextResponse.json(
      { ok: false, error: "Une erreur est survenue. Réessaie dans un instant." },
      { status: 500 }
    );
  }

  if ((existing.count ?? 0) >= CLUB_REQUEST_LIMITS.perEmail) {
    return NextResponse.json(
      { ok: false, error: "Tu as déjà fait beaucoup de demandes. Merci !" },
      { status: 429 }
    );
  }

  const inserted = await supabaseAdmin.from("club_requests").upsert(
    {
      email: value.email,
      city: value.city,
      club_name: value.club,
      city_key: value.cityKey,
      club_key: value.clubKey,
      source: value.source,
      consented_at: new Date().toISOString(),
    },
    { onConflict: "email,city_key,club_key", ignoreDuplicates: true }
  );

  if (inserted.error) {
    console.error("club_requests : enregistrement impossible", inserted.error.code);
    return NextResponse.json(
      { ok: false, error: "Une erreur est survenue. Réessaie dans un instant." },
      { status: 500 }
    );
  }

  const demand = await supabaseAdmin
    .from("club_requests")
    .select("id", { count: "exact", head: true })
    .eq("city_key", value.cityKey)
    .eq("club_key", value.clubKey);

  const count = demand.error ? 0 : demand.count ?? 0;

  return NextResponse.json({
    ok: true,
    demandCount:
      count >= CLUB_REQUEST_LIMITS.publicCountThreshold ? count : null,
  });
}
