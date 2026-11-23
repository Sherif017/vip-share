import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";

import { getAdminAccess, canManageClub } from "@/lib/admin-access";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { createClient } from "@/lib/supabase/server";
import {
  ensureClubStripeAccount,
  createOnboardingLink,
  resetClubStripeConnection,
  StripeConnectInputError,
} from "@/lib/stripe-connect";

/**
 * POST /api/admin/clubs/[id]/stripe-onboarding
 *
 * Crée (si besoin) le compte Stripe Connect du club puis renvoie une URL
 * d'onboarding hébergé Stripe fraîche. Un manager club ou un admin K-RÉ
 * peut appeler cette route indifféremment pour démarrer OU reprendre un
 * onboarding incomplet (les Account Links sont à usage unique et expirent
 * en quelques minutes — on en génère systématiquement un nouveau).
 *
 * Corps JSON, tous les champs facultatifs :
 *   - country   : pays du nouveau compte (FR par défaut), limité aux pays
 *                 vers lesquels K-RÉ peut verser des fonds ;
 *   - dedicated : true pour remplacer un compte Stripe existant non
 *                 opérationnel par un compte dédié K-RÉ. Refusé par la
 *                 base dès qu'un argent est en jeu.
 *
 * Le manager ne voit ni ne saisit jamais de clé API Stripe.
 */
export async function POST(
  request: Request,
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

  const body = await request.json().catch(() => null);

  const country =
    body && typeof body.country === "string" ? body.country : null;

  const dedicated = body?.dedicated === true;

  try {
    const { data: club, error: clubError } = await supabaseAdmin
      .from("clubs")
      .select(
        "stripe_account_id, stripe_connection_type, stripe_charges_enabled, stripe_payouts_enabled"
      )
      .eq("id", clubId)
      .maybeSingle();

    if (clubError) throw clubError;

    if (!club) {
      return NextResponse.json(
        { error: "Établissement introuvable." },
        { status: 404 }
      );
    }

    // Un compte Stripe existant (OAuth) est déjà relié à ce club.
    if (club.stripe_connection_type === "oauth") {
      if (club.stripe_charges_enabled || club.stripe_payouts_enabled) {
        return NextResponse.json(
          {
            error: "Votre compte Stripe est déjà actif.",
            reason: "already_active",
          },
          { status: 409 }
        );
      }

      if (!dedicated) {
        return NextResponse.json(
          {
            error:
              "Un compte Stripe existant est déjà relié à votre établissement. Pour le remplacer, choisissez « Créer un compte dédié K-RÉ ».",
            reason: "oauth_connected",
          },
          { status: 409 }
        );
      }

      const reset = await resetClubStripeConnection(
        clubId,
        access.userId
      );

      if (!reset.ok) {
        return NextResponse.json(
          {
            error:
              reset.reason === "financial_history"
                ? "Votre établissement a déjà des réservations liées à ce compte Stripe : il ne peut plus être remplacé automatiquement. Contactez K-RÉ."
                : "Ce compte Stripe est déjà opérationnel et ne peut pas être remplacé.",
            reason: reset.reason,
          },
          { status: 409 }
        );
      }
    }

    // Email de l'organisateur : évite de le ressaisir chez Stripe.
    let email: string | null = null;

    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      email = data.user?.email ?? null;
    } catch {
      email = null;
    }

    const stripeAccountId = await ensureClubStripeAccount(clubId, {
      country,
      email,
    });

    const account = await stripe.accounts.retrieve(stripeAccountId);

    if (account.controller?.stripe_dashboard?.type !== "express") {
      return NextResponse.json(
        {
          error:
            "Ce compte Stripe ne peut pas être complété depuis K-RÉ. Utilisez « J'ai déjà un compte Stripe » ou créez un compte dédié K-RÉ.",
          reason: "not_express",
        },
        { status: 409 }
      );
    }

    const origin = new URL(request.url).origin;

    const returnUrl = new URL("/admin", origin);
    returnUrl.searchParams.set("stripe", "return");
    returnUrl.searchParams.set("club_id", clubId);

    const refreshUrl = new URL("/admin", origin);
    refreshUrl.searchParams.set("stripe", "refresh");
    refreshUrl.searchParams.set("club_id", clubId);

    const url = await createOnboardingLink({
      stripeAccountId,
      returnUrl: returnUrl.toString(),
      refreshUrl: refreshUrl.toString(),
    });

    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof StripeConnectInputError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }

    console.error("stripe-onboarding: échec", {
      clubId,
      message: error instanceof Error ? error.message : "Erreur inconnue",
    });
    return NextResponse.json(
      { error: "Impossible de démarrer l'activation des paiements pour le moment." },
      { status: 500 }
    );
  }
}
