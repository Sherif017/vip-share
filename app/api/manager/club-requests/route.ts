import { NextResponse } from "next/server";

import { getAdminAccess } from "@/lib/admin-access";
import { normalizeEmail } from "@/lib/club-requests";
import { supabaseAdmin } from "@/lib/supabase-admin";

async function requireManager() {
  const access = await getAdminAccess();

  if (!access) {
    return {
      error: NextResponse.json(
        { success: false, error: "Utilisateur non connecté." },
        { status: 401 }
      ),
    };
  }

  if (!access.isManager) {
    return {
      error: NextResponse.json(
        { success: false, error: "Accès réservé à K-RÉ." },
        { status: 403 }
      ),
    };
  }

  return { access };
}

/** Marque toutes les demandes d'un club (ville + club) comme contactées ou à contacter. */
export async function PATCH(request: Request) {
  const guard = await requireManager();
  if (guard.error) return guard.error;

  const body = await request.json().catch(() => ({}));
  const cityKey = typeof body.cityKey === "string" ? body.cityKey : "";
  const clubKey = typeof body.clubKey === "string" ? body.clubKey : "";
  const status = body.status;

  if (!cityKey || !clubKey || (status !== "new" && status !== "contacted")) {
    return NextResponse.json(
      { success: false, error: "Demande invalide." },
      { status: 400 }
    );
  }

  const { error } = await supabaseAdmin
    .from("club_requests")
    .update({ status })
    .eq("city_key", cityKey)
    .eq("club_key", clubKey);

  if (error) {
    console.error("club_requests : mise à jour impossible", error.code);
    return NextResponse.json(
      { success: false, error: "Mise à jour impossible." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true });
}

/**
 * Droit à l'effacement : supprime toutes les demandes d'une adresse e-mail,
 * à la demande de la personne. Irréversible, d'où la confirmation côté écran.
 */
export async function DELETE(request: Request) {
  const guard = await requireManager();
  if (guard.error) return guard.error;

  const body = await request.json().catch(() => ({}));
  const email = normalizeEmail(body.email);

  if (!email.includes("@")) {
    return NextResponse.json(
      { success: false, error: "Adresse e-mail invalide." },
      { status: 400 }
    );
  }

  const { data, error } = await supabaseAdmin
    .from("club_requests")
    .delete()
    .eq("email", email)
    .select("id");

  if (error) {
    console.error("club_requests : suppression impossible", error.code);
    return NextResponse.json(
      { success: false, error: "Suppression impossible." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, deleted: data?.length ?? 0 });
}
