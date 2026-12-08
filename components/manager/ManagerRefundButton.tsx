"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Props = {
  reservationId: string;
  amountLabel: string;
  feeLabel: string;
};

export default function ManagerRefundButton({
  reservationId,
  amountLabel,
  feeLabel,
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function refund() {
    if (loading) {
      return;
    }

    const confirmation = window.prompt(
      `REMBOURSEMENT\n\nLe client sera remboursé de ${amountLabel} (prix VIP) sur sa carte. Les frais de service (${feeLabel}) ne sont pas remboursés. Son pass VIP sera annulé.\n\nTape exactement : REMBOURSER`
    );

    if (confirmation !== "REMBOURSER") {
      setMessage("Remboursement annulé.");
      return;
    }

    setLoading(true);
    setMessage("");

    try {
      const response = await fetch(
        `/api/manager/reservations/${reservationId}/refund`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: "Remboursement décidé par K-RÉ",
          }),
        }
      );

      const data = await response
        .json()
        .catch(() => ({}));

      if (!response.ok || data.success === false) {
        setMessage(
          data.error || "Remboursement impossible."
        );
        return;
      }

      setMessage("Remboursement effectué.");
      router.refresh();
    } catch {
      setMessage("Erreur réseau, réessaie.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={refund}
        disabled={loading}
        className="rounded-full border border-red-900 px-3 py-1 text-xs text-red-300 transition hover:border-red-700 disabled:opacity-50"
      >
        {loading ? "Traitement…" : "Rembourser"}
      </button>

      {message && (
        <p className="mt-2 text-xs text-[#A7A7A7]">
          {message}
        </p>
      )}
    </div>
  );
}
