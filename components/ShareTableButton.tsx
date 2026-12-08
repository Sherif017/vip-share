"use client";

import { useState } from "react";

import {
  seatsLeftLabel,
  tableInviteMessage,
  tableInviteUrl,
} from "@/lib/table-invite";

type ShareTableButtonProps = {
  eventSlug: string;
  offerId: string;
  eventName: string;
  clubName: string;
  tableNumber: string;
  remaining: number;
};

export default function ShareTableButton({
  eventSlug,
  offerId,
  eventName,
  clubName,
  tableNumber,
  remaining,
}: ShareTableButtonProps) {
  const [feedback, setFeedback] = useState("");

  if (remaining <= 0) {
    return (
      <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950 p-6">
        <h2 className="text-lg font-semibold">Ta table est complète</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Toutes les places de la table K-RÉ {tableNumber} sont réservées.
        </p>
      </section>
    );
  }

  function inviteDetails() {
    const url = tableInviteUrl(window.location.origin, eventSlug, offerId);

    return {
      url,
      message: tableInviteMessage({
        eventName,
        clubName,
        tableNumber,
        remaining,
        url,
      }),
    };
  }

  async function copyLink() {
    const { message } = inviteDetails();

    try {
      await navigator.clipboard.writeText(message);
      setFeedback("Lien copié. Colle-le dans ton groupe.");
    } catch {
      setFeedback("Copie impossible. Utilise WhatsApp ou partage depuis ton navigateur.");
    }
  }

  async function share() {
    const { url, message } = inviteDetails();

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Rejoins ma table K-RÉ ${tableNumber}`,
          text: message.replace(url, "").trim(),
          url,
        });
        return;
      } catch (error) {
        // L'utilisateur a fermé la fenêtre de partage : rien à faire.
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    await copyLink();
  }

  function whatsappHref() {
    // Calculé au clic : window n'existe pas pendant le rendu serveur.
    return `https://wa.me/?text=${encodeURIComponent(
      inviteDetails().message
    )}`;
  }

  return (
    <section
      className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950 p-6"
      aria-labelledby="share-table-title"
    >
      <p className="text-xs uppercase tracking-wider text-zinc-500">
        Ta table
      </p>

      <h2 id="share-table-title" className="mt-2 text-lg font-semibold">
        Invite tes amis à ta table
      </h2>

      <p className="mt-3 text-sm leading-6 text-zinc-400">
        Il reste {seatsLeftLabel(remaining)} sur la table K-RÉ {tableNumber}.
        Chaque ami règle sa propre place en ligne : plus la table se remplit,
        plus la soirée est assurée.
      </p>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={share}
          className="kre-primary-cta rounded-2xl px-6 py-3 text-sm font-semibold transition"
        >
          Inviter des amis
        </button>

        <button
          type="button"
          onClick={() => {
            window.open(whatsappHref(), "_blank", "noopener,noreferrer");
          }}
          className="rounded-2xl border border-zinc-700 px-6 py-3 text-sm font-semibold transition hover:border-zinc-500"
        >
          WhatsApp
        </button>

        <button
          type="button"
          onClick={copyLink}
          className="rounded-2xl border border-zinc-800 px-6 py-3 text-sm text-zinc-300 transition hover:border-zinc-600"
        >
          Copier le lien
        </button>
      </div>

      {feedback && (
        <p className="mt-3 text-sm text-zinc-400" role="status">
          {feedback}
        </p>
      )}
    </section>
  );
}
