import { NextResponse } from "next/server";

import { getAdminAccess, canManageClub } from "@/lib/admin-access";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { refreshClubStripeStatus } from "@/lib/stripe-connect";

export const runtime = "nodejs";

/*
 * Délai minimal entre deux actualisations d'un même club : le bouton
 * « Actualiser » ne doit pas pouvoir saturer l'API Stripe.
 */
const COOLDOWN_MS = 5_000;

/**
 * POST /api/admin/clubs/[id]/stripe-refresh
 *
 * Relit le compte Stripe du club et met son état à jour, sans attendre
 * le webhook. Ne modifie jamais le compte associé, uniquement son état.
 * Réservé aux personnes qui gèrent ce club.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: clubId } = await params;

  const access = await getAdminAccess();

  if (!access) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  if (!canManageClub(access, clubId)) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  try {
    const { data: club, error } = await supabaseAdmin
      .from("clubs")
      .select("stripe_account_updated_at")
      .eq("id", clubId)
      .maybeSingle();

    if (error) throw error;

    if (!club) {
      return NextResponse.json(
        { error: "Établissement introuvable." },
        { status: 404 }
      );
    }

    const lastUpdate = club.stripe_account_updated_at
      ? new Date(club.stripe_account_updated_at).getTime()
      : 0;

    if (Date.now() - lastUpdate < COOLDOWN_MS) {
      return NextResponse.json({ ok: true, throttled: true });
    }

    const { assessment, connected } = await refreshClubStripeStatus(clubId);

    return NextResponse.json({
      ok: true,
      connected,
      ready: assessment?.financiallyReady ?? false,
      level: assessment?.level ?? null,
    });
  } catch (error) {
    console.error("stripe-refresh: échec", {
      clubId,
      message: error instanceof Error ? error.message : "Erreur inconnue",
    });

    return NextResponse.json(
      {
        error:
          "Impossible de vérifier votre compte Stripe pour le moment. Réessayez dans un instant.",
      },
      { status: 502 }
    );
  }
}
