"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ClubRequestStatusButton({
  cityKey,
  clubKey,
  status,
}: {
  cityKey: string;
  clubKey: string;
  status: "new" | "contacted";
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const next = status === "contacted" ? "new" : "contacted";

  async function toggle() {
    setLoading(true);
    setMessage("");

    try {
      const response = await fetch("/api/manager/club-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cityKey, clubKey, status: next }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Mise à jour impossible.");
      }

      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <span>
      <button
        type="button"
        onClick={toggle}
        disabled={loading}
        className="rounded-full border border-white/15 px-3 py-1 text-xs text-[#F7F4EE] transition hover:border-white/30 disabled:opacity-50"
      >
        {status === "contacted" ? "Remettre à contacter" : "Marquer contacté"}
      </button>
      {message && <span className="ml-2 text-xs text-red-300">{message}</span>}
    </span>
  );
}

export function ClubRequestEraseForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function erase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (!email.includes("@")) {
      setMessage("Entre une adresse e-mail valide.");
      return;
    }

    const typed = window.prompt(
      `Supprimer définitivement toutes les demandes de ${email} ?\n\nCette action est irréversible. Tape SUPPRIMER pour confirmer.`
    );

    if (typed !== "SUPPRIMER") {
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/manager/club-requests", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Suppression impossible.");
      }

      setMessage(`${data.deleted} demande(s) supprimée(s).`);
      setEmail("");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Erreur.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={erase} className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="adresse@exemple.com"
        className="w-full rounded-xl border border-white/15 bg-black px-4 py-2 text-sm text-white placeholder:text-zinc-600 sm:max-w-xs"
      />
      <button
        type="submit"
        disabled={loading}
        className="rounded-full border border-red-900/60 px-4 py-2 text-sm text-red-300 transition hover:border-red-700 disabled:opacity-50"
      >
        Supprimer les demandes de cet e-mail
      </button>
      {message && <span className="text-sm text-zinc-400">{message}</span>}
    </form>
  );
}
