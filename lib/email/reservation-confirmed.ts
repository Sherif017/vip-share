import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  TABLE_NOT_FULL_OUTCOME,
  TABLE_NOT_FULL_INTRO,
  TABLE_NOT_FULL_TITLE,
} from "@/lib/table-not-full-copy";
import { SITE_URL, tableInvitePath } from "@/lib/table-invite";
import { getServiceFeesByReservation } from "@/lib/reservation-fees";
import { claimAndSend } from "@/lib/email/dispatch";
import {
  emailShell,
  escapeHtml,
  factCard,
  factLine,
  formatEuros,
  RESERVATIONS_URL,
} from "@/lib/email/shared";

const EMAIL_TYPE = "reservation_confirmed";

/**
 * Dispatches the "reservation confirmed" email for a given reservation.
 *
 * Safe to call on every webhook delivery — first attempt, Stripe replay,
 * or manual redelivery from the Stripe dashboard. The DB claim
 * (claim_reservation_email, via claimAndSend) is the real
 * concurrency/idempotency guard, not this function's control flow.
 *
 * NEVER throws. Any failure is logged and leaves the tracking row in a
 * retryable state; it must never affect the caller's response to Stripe
 * or the reservation's confirmed status.
 */
export async function dispatchReservationConfirmedEmail(
  reservationId: string
) {
  await claimAndSend({
    reservationId,
    emailType: EMAIL_TYPE,
    idempotencyKey: `reservation-confirmed/${reservationId}`,
    buildMessage: () => buildMessage(reservationId),
  });
}

async function buildMessage(reservationId: string) {
  const { data: reservation, error } = await supabaseAdmin
    .from("reservations")
    .select(
      `
      firstname,
      email,
      quantity,
      reservation_code,
      deposit_paid,
      remaining_amount,
      vip_offers ( id, table_number ),
      events (
        slug,
        name,
        event_date,
        start_time,
        clubs ( name, city )
      )
    `
    )
    .eq("id", reservationId)
    .maybeSingle();

  if (error) throw error;
  if (!reservation) throw new Error("Réservation introuvable pour l'email.");

  const offer = Array.isArray(reservation.vip_offers)
    ? reservation.vip_offers[0]
    : reservation.vip_offers;

  const event = Array.isArray(reservation.events)
    ? reservation.events[0]
    : reservation.events;

  const club = event
    ? Array.isArray(event.clubs)
      ? event.clubs[0]
      : event.clubs
    : null;

  if (!offer || !event || !club) {
    throw new Error("Données de réservation incomplètes pour l'email.");
  }

  if (!reservation.email) {
    throw new Error("Adresse email absente sur la réservation.");
  }

  const quantity = Number(reservation.quantity);
  const depositPaid = Number(reservation.deposit_paid);
  const remainingAmount = Number(reservation.remaining_amount);
  const serviceFee =
    (await getServiceFeesByReservation([reservationId])).get(reservationId) ?? 0;

  const rows = [
    factLine("", event.name, { emphasis: true }),
    factLine("", `${club.name} — ${club.city}`),
    factLine("", `${event.event_date} · ${event.start_time}`),
    factLine("Table", offer.table_number),
    factLine("Places", `${quantity} place${quantity > 1 ? "s" : ""}`),
    factLine("Réf.", reservation.reservation_code),
  ];

  if (serviceFee > 0) {
    rows.push(factLine("Frais de service", formatEuros(serviceFee)));
  }

  rows.push(
    factLine(
      remainingAmount > 0 ? "Acompte payé" : "Payé",
      formatEuros(depositPaid + serviceFee)
    )
  );

  if (remainingAmount > 0) {
    rows.push(factLine("Restant sur place", formatEuros(remainingAmount)));
  }

  const html = emailShell({
    heading: "Ta place en VIP.",
    subheading: `Ta réservation est enregistrée, ${reservation.firstname}.`,
    bodyHtml: factCard(rows) + inviteFriendsHtml(offer.id, event.slug) + tableNotFullHtml(),
    ctaUrl: RESERVATIONS_URL,
    ctaLabel: "Voir ma réservation",
  });

  return {
    to: reservation.email,
    subject: "Ta réservation K-RÉ est enregistrée ✨",
    html,
  };
}

function tableNotFullHtml() {
  return `<div style="border-top:1px solid rgba(216,181,106,0.2);margin-top:20px;padding-top:16px;">
    <p style="margin:0 0 6px;color:#f7f4ee;font-weight:bold;font-size:14px;">${escapeHtml(TABLE_NOT_FULL_TITLE)}</p>
    <p style="margin:0 0 8px;color:#c9c4ba;font-size:13px;line-height:1.5;">${escapeHtml(TABLE_NOT_FULL_INTRO)}</p>
    <p style="margin:0;color:#c9c4ba;font-size:13px;line-height:1.5;">${escapeHtml(TABLE_NOT_FULL_OUTCOME)}</p>
  </div>`;
}

function inviteFriendsHtml(offerId: unknown, eventSlug: unknown) {
  if (typeof offerId !== "string" || typeof eventSlug !== "string") {
    return "";
  }

  const url = `${SITE_URL}${tableInvitePath(eventSlug, offerId)}&utm_source=email&utm_medium=table_invite`;

  return `<div style="margin-top:20px;text-align:center;">
    <p style="margin:0 0 10px;color:#c9c4ba;font-size:13px;line-height:1.5;">Plus la table se remplit, plus la soirée est assurée.</p>
    <a href="${escapeHtml(url)}" style="display:inline-block;border:1px solid #d8b56a;color:#d8b56a;font-weight:bold;text-decoration:none;padding:10px 22px;border-radius:999px;font-size:13px;">Invite tes amis à ta table</a>
  </div>`;
}
