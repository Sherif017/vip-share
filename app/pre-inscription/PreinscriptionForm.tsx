"use client";

import Link from "next/link";
import { useState } from "react";

const inputClass =
  "mt-2 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-base text-white placeholder:text-zinc-600 focus:border-champagne focus:outline-none";

export default function PreinscriptionForm({
  source,
}: {
  source: string | null;
}) {
  const [city, setCity] = useState("");
  const [club, setClub] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{
    club: string;
    demandCount: number | null;
  } | null>(null);
  const [shareMessage, setShareMessage] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!city.trim()) return setError("Indique ta ville.");
    if (!club.trim()) return setError("Indique le nom du club.");
    if (!email.trim()) return setError("Entre ton adresse e-mail.");
    if (!consent) {
      return setError(
        "Confirme que tu as 18 ans ou plus et que tu acceptes d'être prévenu par e-mail."
      );
    }

    setLoading(true);

    try {
      const response = await fetch("/api/club-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city,
          club,
          email,
          consent,
          website,
          source,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.ok) {
        throw new Error(
          data.error || "Une erreur est survenue. Réessaie dans un instant."
        );
      }

      setDone({ club: club.trim(), demandCount: data.demandCount ?? null });
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Une erreur est survenue. Réessaie dans un instant."
      );
    } finally {
      setLoading(false);
    }
  }

  async function shareLink() {
    const url = `${window.location.origin}/pre-inscription?src=share`;
    const text = "Dis quel club tu veux voir sur K-RÉ :";

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "K-RÉ", text, url });
        return;
      } catch (shareError) {
        if (
          shareError instanceof DOMException &&
          shareError.name === "AbortError"
        ) {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShareMessage("Lien copié. Colle-le dans ton groupe.");
    } catch {
      setShareMessage("Copie impossible depuis ce navigateur.");
    }
  }

  if (done) {
    return (
      <div className="mt-10 rounded-2xl border border-white/[0.08] bg-zinc-950 p-7">
        <p className="eyebrow text-champagne">C&apos;est noté</p>

        <h2 className="mt-2 font-display text-3xl text-cream">
          On te prévient dès que {done.club} rejoint K-RÉ.
        </h2>

        {done.demandCount !== null && (
          <p className="mt-4 rounded-xl border border-zinc-800 p-4 text-sm leading-6 text-zinc-300">
            {done.demandCount} personnes ont déjà demandé ce club.
          </p>
        )}

        <p className="mt-5 text-sm leading-6 text-muted">
          Plus un club est demandé, plus il a de raisons de nous rejoindre.
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={shareLink}
            className="kre-primary-cta rounded-2xl px-6 py-3 text-sm font-semibold transition"
          >
            Inviter des amis à demander ce club
          </button>

          <Link
            href="/events"
            className="rounded-2xl border border-zinc-700 px-6 py-3 text-center text-sm font-semibold transition hover:border-zinc-500"
          >
            Voir les soirées disponibles
          </Link>
        </div>

        {shareMessage && (
          <p className="mt-3 text-sm text-zinc-400" role="status">
            {shareMessage}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-10 space-y-6" noValidate>
      <label className="block text-sm text-zinc-300">
        Ville
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          maxLength={80}
          placeholder="Ta ville"
          autoComplete="address-level2"
          className={inputClass}
        />
      </label>

      <label className="block text-sm text-zinc-300">
        Club souhaité
        <input
          type="text"
          value={club}
          onChange={(e) => setClub(e.target.value)}
          maxLength={120}
          placeholder="Nom du club"
          className={inputClass}
        />
      </label>

      <label className="block text-sm text-zinc-300">
        E-mail
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
          placeholder="prenom@exemple.com"
          autoComplete="email"
          className={inputClass}
        />
      </label>

      <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
        <label>
          Ne pas remplir
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </label>
      </div>

      <label className="flex cursor-pointer gap-3">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1"
        />
        <span className="text-sm leading-6 text-zinc-400">
          J&apos;ai 18 ans ou plus et j&apos;accepte d&apos;être prévenu par
          e-mail quand ce club arrive sur K-RÉ. Je peux me désinscrire à tout
          moment, voir la{" "}
          <Link
            href="/privacy"
            target="_blank"
            className="text-white underline underline-offset-4 hover:text-zinc-300"
          >
            politique de confidentialité
          </Link>
          .
        </span>
      </label>

      {error && (
        <div className="rounded-xl border border-red-900 bg-red-950/40 px-4 py-3">
          <p className="text-sm text-red-400" role="alert">
            {error}
          </p>
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="kre-primary-cta w-full rounded-2xl py-4 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
      >
        {loading ? "Envoi en cours…" : "Prévenez-moi"}
      </button>
    </form>
  );
}
