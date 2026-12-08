import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";

/**
 * Service fees (in euros) actually charged to customers, per reservation.
 *
 * Reads confirmed payment_transactions only, so the amount displayed to the
 * customer always matches what was debited (VIP price + service fee).
 * Callers must have already verified that the reservations belong to the
 * current user: this helper uses the service role and does no ownership check.
 */
export async function getServiceFeesByReservation(
  reservationIds: string[]
): Promise<Map<string, number>> {
  const fees = new Map<string, number>();

  if (reservationIds.length === 0) {
    return fees;
  }

  const { data, error } = await supabaseAdmin
    .from("payment_transactions")
    .select("reservation_id, service_fee_cents")
    .in("reservation_id", reservationIds)
    .eq("status", "confirmed");

  if (error) {
    console.error("Erreur récupération frais de service :", error);
    return fees;
  }

  for (const row of data ?? []) {
    const cents = Number(row.service_fee_cents);

    if (!Number.isFinite(cents) || cents <= 0) {
      continue;
    }

    fees.set(
      row.reservation_id as string,
      (fees.get(row.reservation_id as string) ?? 0) + cents / 100
    );
  }

  return fees;
}
