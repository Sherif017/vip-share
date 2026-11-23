"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
  SETTLEMENT_COUNTRIES,
  countryName,
  type FixKind,
  type Issue,
  type Level,
} from "@/lib/stripe-account-status";

type Action = "express" | "oauth" | "dedicated" | "refresh";

const SUPPORT_EMAIL = "support@k-re.org";

/*
 * Messages affichés quand la base ou le serveur refuse une action.
 * Chaque message dit pourquoi ET ce qu'il est possible de faire.
 */
const REASON_MESSAGES: Record<string, string> = {
  already_active:
    "Un compte Stripe actif est déjà configuré pour ce club.",
  financial_history:
    "Des réservations sont déjà liées à ce club : son compte Stripe ne peut plus être changé automatiquement. Écrivez-nous, nous vous aidons rapidement.",
  account_not_replaceable:
    "Ce compte ne peut pas être remplacé automatiquement. Écrivez-nous, nous vous aidons rapidement.",
  oauth_connected:
    "Un compte Stripe existant est déjà relié à votre établissement. Pour le remplacer, choisissez « Créer un compte dédié K-RÉ ».",
  not_express:
    "Ce compte ne peut pas être complété depuis K-RÉ. Utilisez « J'ai déjà un compte Stripe » ou créez un compte dédié K-RÉ.",
};

const LEVEL_BADGE: Record<Level, { label: string; className: string }> = {
  ready: {
    label: "Paiements activés",
    className: "bg-emerald-500/10 text-emerald-400",
  },
  pending: {
    label: "Vérification en cours",
    className: "bg-amber-500/10 text-amber-400",
  },
  action_required: {
    label: "Action requise",
    className: "bg-amber-500/10 text-amber-400",
  },
  restricted: {
    label: "Compte restreint",
    className: "bg-orange-500/10 text-orange-400",
  },
  incompatible: {
    label: "Compte non utilisable",
    className: "bg-red-500/10 text-red-400",
  },
};

const LEVEL_HEADLINE: Record<Level, string> = {
  ready: "Votre compte Stripe est connecté",
  pending: "Stripe vérifie votre compte",
  action_required: "Une action est nécessaire",
  restricted: "Votre compte est temporairement restreint",
  incompatible: "Ce compte ne peut pas être utilisé avec K-RÉ",
};

const FIX_LABEL: Record<FixKind, string> = {
  continue_onboarding: "Continuer sur Stripe ↗",
  open_stripe: "Ouvrir mon compte Stripe ↗",
  refresh: "Actualiser le statut",
  switch_account: "Utiliser un autre compte Stripe ↗",
  create_dedicated_account: "Créer un compte dédié K-RÉ ↗",
  contact_support: "Contacter K-RÉ",
  none: "",
};

function sortedCountries() {
  const names = SETTLEMENT_COUNTRIES.map((code) => ({
    code,
    name: countryName(code),
  }));

  names.sort((a, b) => a.name.localeCompare(b.name, "fr"));

  return [
    ...names.filter((c) => c.code === "FR"),
    ...names.filter((c) => c.code !== "FR"),
  ];
}

export default function StripeConnectStatusCard({
  clubId,
  clubName,
  connected,
  ready,
  oauthEnabled = false,
  connectionType = null,
  oauthRevoked = false,
  level = null,
  issues = [],
  primaryFix = "none",
  canReplace = true,
}: {
  clubId: string;
  clubName: string;
  /** Un compte Stripe est relié à ce club (même s'il n'est pas validé). */
  connected: boolean;
  /** Ventes et versements activés. */
  ready: boolean;
  oauthEnabled?: boolean;
  connectionType?: "express" | "oauth" | null;
  oauthRevoked?: boolean;
  level?: Level | null;
  issues?: Issue[];
  primaryFix?: FixKind;
  /** Aucun argent en jeu : changer de compte est possible. */
  canReplace?: boolean;
}) {
  const router = useRouter();

  const [loading, setLoading] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [country, setCountry] = useState("FR");

  async function run(action: Action) {
    if (loading) return;

    setLoading(action);
    setError(null);
    setInfo(null);

    try {
      if (action === "refresh") {
        const res = await fetch(
          `/api/admin/clubs/${clubId}/stripe-refresh`,
          { method: "POST" }
        );

        const body = await res.json().catch(() => null);

        if (!res.ok) {
          throw new Error(
            body?.error ??
              "Impossible de vérifier votre compte pour le moment."
          );
        }

        setInfo(
          body?.ready
            ? "Votre compte est maintenant activé."
            : "Statut actualisé."
        );

        router.refresh();
        setLoading(null);
        return;
      }

      const endpoint =
        action === "oauth" ? "stripe-oauth" : "stripe-onboarding";

      const payload =
        action === "dedicated"
          ? { dedicated: true, country }
          : action === "express"
            ? { country }
            : undefined;

      const res = await fetch(
        `/api/admin/clubs/${clubId}/${endpoint}`,
        {
          method: "POST",
          ...(payload
            ? {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              }
            : {}),
        }
      );

      const body = await res.json().catch(() => null);

      if (!res.ok || !body?.url) {
        throw new Error(
          REASON_MESSAGES[body?.reason] ??
            body?.error ??
            "Impossible de démarrer la connexion Stripe."
        );
      }

      window.location.assign(body.url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Une erreur est survenue. Veuillez réessayer."
      );

      setLoading(null);
    }
  }

  function trigger(fix: FixKind) {
    switch (fix) {
      case "continue_onboarding":
        return run("express");
      case "switch_account":
        return run("oauth");
      case "create_dedicated_account":
        return run("dedicated");
      case "refresh":
        return run("refresh");
      default:
        return undefined;
    }
  }

  const supportHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    `Compte Stripe — ${clubName}`
  )}`;

  function renderAction(fix: FixKind, primary: boolean) {
    const className = primary
      ? "kre-primary-cta w-full rounded-full px-4 py-3 text-center text-sm font-semibold disabled:opacity-50"
      : "w-full rounded-full border border-white/15 px-4 py-3 text-center text-sm font-semibold text-cream transition hover:border-white/30 disabled:opacity-50";

    if (fix === "none") return null;

    if (fix === "open_stripe") {
      return (
        <a
          href="https://dashboard.stripe.com/"
          target="_blank"
          rel="noopener noreferrer"
          className={`block ${className}`}
        >
          {FIX_LABEL[fix]}
        </a>
      );
    }

    if (fix === "contact_support") {
      return (
        <a href={supportHref} className={`block ${className}`}>
          {FIX_LABEL[fix]}
        </a>
      );
    }

    // Les actions de remplacement n'existent que si rien n'est en jeu.
    if (
      (fix === "switch_account" || fix === "create_dedicated_account") &&
      !canReplace
    ) {
      return null;
    }

    if (fix === "switch_account" && !oauthEnabled) return null;

    const action: Action =
      fix === "switch_account"
        ? "oauth"
        : fix === "create_dedicated_account"
          ? "dedicated"
          : fix === "refresh"
            ? "refresh"
            : "express";

    return (
      <button
        type="button"
        disabled={loading !== null}
        onClick={() => trigger(fix)}
        className={className}
      >
        {loading === action ? "Patientez..." : FIX_LABEL[fix]}
      </button>
    );
  }

  const feedback = (
    <>
      {info && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm text-emerald-300"
        >
          {info}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-400"
        >
          {error}
        </p>
      )}
    </>
  );

  // ------------------------------------------------------------------
  // 1. Autorisation OAuth révoquée
  // ------------------------------------------------------------------

  if (connected && connectionType === "oauth" && oauthRevoked) {
    return (
      <section className="rounded-2xl border border-amber-500/20 bg-zinc-950 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-400">{clubName}</p>
          <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
            Compte déconnecté
          </span>
        </div>

        <h3 className="mt-5 text-xl font-semibold tracking-tight text-cream">
          Reconnectez votre compte Stripe
        </h3>

        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Votre autorisation Stripe a été révoquée. Reconnectez votre compte
          initial pour réactiver vos paiements.
        </p>

        <div className="my-5 space-y-2 text-sm text-zinc-300">
          {[
            "Vos réservations sont conservées",
            "Votre historique financier est conservé",
            "Vos revenus restent comptabilisés",
          ].map((item) => (
            <div key={item} className="flex items-center gap-3">
              <span className="text-emerald-400">✓</span>
              <span>{item}</span>
            </div>
          ))}
        </div>

        {oauthEnabled ? (
          <button
            type="button"
            disabled={loading !== null}
            onClick={() => run("oauth")}
            className="kre-primary-cta w-full rounded-full px-4 py-3 text-sm font-semibold disabled:opacity-50"
          >
            {loading === "oauth"
              ? "Redirection..."
              : "Reconnecter mon compte Stripe ↗"}
          </button>
        ) : (
          <a
            href={supportHref}
            className="block w-full rounded-full border border-white/15 px-4 py-3 text-center text-sm font-semibold text-cream"
          >
            La reconnexion est temporairement indisponible — Contacter K-RÉ
          </a>
        )}

        {feedback}
      </section>
    );
  }

  // ------------------------------------------------------------------
  // 2. Paiements activés
  // ------------------------------------------------------------------

  if (connected && ready) {
    return (
      <section className="rounded-2xl border border-white/10 bg-zinc-950 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-400">{clubName}</p>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${LEVEL_BADGE.ready.className}`}
          >
            {LEVEL_BADGE.ready.label}
          </span>
        </div>

        <div className="mt-5 flex items-center gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-xl text-emerald-400">
            ✓
          </span>

          <div>
            <h3 className="font-semibold text-cream">
              Votre compte Stripe est connecté
            </h3>
            <p className="mt-1 text-sm text-zinc-400">
              Les réservations et les versements sont activés pour votre
              établissement.
            </p>
          </div>
        </div>

        {issues
          .filter((i) => i.severity === "info")
          .map((i) => (
            <p
              key={i.code}
              className="mt-4 rounded-xl border border-white/10 p-3 text-xs leading-relaxed text-zinc-400"
            >
              {i.detail}
            </p>
          ))}

        {feedback}
      </section>
    );
  }

  // ------------------------------------------------------------------
  // 3. Compte relié mais pas encore opérationnel : diagnostic précis
  // ------------------------------------------------------------------

  if (connected) {
    const current: Level = level ?? "pending";
    const badge = LEVEL_BADGE[current];
    const blocking = issues.filter((i) => i.severity === "blocking");
    const notes = issues.filter((i) => i.severity === "info");

    const secondary: FixKind[] = [];

    if (primaryFix !== "refresh") secondary.push("refresh");

    if (canReplace) {
      for (const alt of [
        ...new Set(blocking.flatMap((i) => i.alternatives)),
        "switch_account" as FixKind,
        "create_dedicated_account" as FixKind,
      ]) {
        if (
          alt !== primaryFix &&
          !secondary.includes(alt) &&
          alt !== "refresh" &&
          alt !== "continue_onboarding" &&
          alt !== "open_stripe" &&
          alt !== "none"
        ) {
          secondary.push(alt);
        }
      }
    }

    return (
      <section
        className={`rounded-2xl border bg-zinc-950 p-5 sm:p-6 ${
          current === "incompatible"
            ? "border-red-500/20"
            : "border-amber-500/20"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-400">{clubName}</p>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.className}`}
          >
            {badge.label}
          </span>
        </div>

        <h3 className="mt-5 text-xl font-semibold tracking-tight text-cream">
          {LEVEL_HEADLINE[current]}
        </h3>

        {current !== "incompatible" && (
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Votre compte est bien relié à K-RÉ. Vous pouvez continuer à
            préparer et publier vos soirées : les réservations s&apos;ouvriront
            automatiquement dès que Stripe aura validé votre compte.
          </p>
        )}

        <ul className="mt-5 space-y-3">
          {blocking.map((item) => (
            <li
              key={item.code}
              className="rounded-xl border border-white/10 bg-white/[0.02] p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-cream">
                  {item.title}
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    item.permanence === "permanent"
                      ? "bg-red-500/10 text-red-400"
                      : "bg-white/[0.07] text-zinc-400"
                  }`}
                >
                  {item.permanence === "permanent"
                    ? "Définitif"
                    : "Temporaire"}
                </span>
              </div>

              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                {item.detail}
              </p>

              {item.items.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm text-zinc-300">
                  {item.items.map((entry) => (
                    <li key={entry} className="flex gap-2">
                      <span className="text-amber-400">•</span>
                      <span>{entry}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>

        {notes.map((note) => (
          <p
            key={note.code}
            className="mt-3 rounded-xl border border-white/10 p-3 text-xs leading-relaxed text-zinc-400"
          >
            {note.detail}
          </p>
        ))}

        <div className="mt-5 space-y-2">
          {renderAction(primaryFix, true)}

          {secondary.map((fix) => (
            <div key={fix}>{renderAction(fix, false)}</div>
          ))}

          {!canReplace && (
            <p className="rounded-xl border border-white/10 p-3 text-xs leading-relaxed text-zinc-400">
              Des réservations sont déjà liées à ce compte : il ne peut plus
              être remplacé automatiquement.{" "}
              <a href={supportHref} className="text-champagne underline">
                Écrivez-nous
              </a>{" "}
              si vous avez besoin d&apos;aide.
            </p>
          )}
        </div>

        {feedback}

        <p className="mt-5 text-center text-xs text-zinc-500">
          Connexion sécurisée · Stripe
        </p>
      </section>
    );
  }

  // ------------------------------------------------------------------
  // 4. Aucun compte relié : deux façons de démarrer
  // ------------------------------------------------------------------

  return (
    <section className="rounded-2xl border border-white/10 bg-zinc-950 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400">{clubName}</p>

        <span className="rounded-full bg-white/[0.07] px-3 py-1 text-xs font-semibold text-zinc-400">
          Paiements non activés
        </span>
      </div>

      <div className="mb-5 mt-5">
        <h3 className="text-xl font-semibold tracking-tight text-cream">
          Activez vos paiements
        </h3>

        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Connectez Stripe pour recevoir les revenus générés par vos
          événements sur K-RÉ. En attendant, vous pouvez déjà créer et
          publier vos soirées : seules les réservations attendent Stripe.
        </p>
      </div>

      <div className={`grid gap-3 ${oauthEnabled ? "sm:grid-cols-2" : ""}`}>
        {oauthEnabled && (
          <div className="flex flex-col rounded-xl border border-[#c6a76d]/40 bg-[#c6a76d]/[0.05] p-5">
            <p className="mb-3 text-xs font-medium uppercase tracking-widest text-[#c6a76d]">
              Compte existant
            </p>

            <h4 className="font-semibold text-cream">
              J&apos;ai déjà un compte Stripe
            </h4>

            <p className="mt-2 text-sm leading-relaxed text-zinc-400">
              Connectez votre compte Stripe existant sans recommencer votre
              inscription.
            </p>

            <p className="mb-5 mt-2 flex-1 text-xs leading-relaxed text-zinc-500">
              Connectez-vous avec vos identifiants Stripe, puis sélectionnez
              votre compte. Si votre compte n&apos;est pas encore entièrement
              validé, vous pourrez tout de même le relier : nous vous
              indiquerons ce qu&apos;il reste à faire.
            </p>

            <button
              type="button"
              disabled={loading !== null}
              onClick={() => run("oauth")}
              className="kre-primary-cta w-full rounded-full px-4 py-3 text-sm font-semibold disabled:opacity-50"
            >
              {loading === "oauth"
                ? "Redirection..."
                : "Connecter mon compte Stripe ↗"}
            </button>
          </div>
        )}

        <div className="flex flex-col rounded-xl border border-white/10 p-5">
          <p className="mb-3 text-xs font-medium uppercase tracking-widest text-zinc-500">
            Nouveau compte
          </p>

          <h4 className="font-semibold text-cream">
            Je n&apos;ai pas encore de compte Stripe
          </h4>

          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Créez votre compte et configurez vos informations de versement.
          </p>

          <label className="mb-5 mt-3 flex flex-1 flex-col gap-1 text-xs text-zinc-500">
            Pays de votre entreprise
            <select
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              className="rounded-lg border border-white/15 bg-black px-3 py-2 text-sm text-cream outline-none focus:border-[#c6a76d]"
            >
              {sortedCountries().map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            disabled={loading !== null}
            onClick={() => run("express")}
            className={
              !oauthEnabled
                ? "kre-primary-cta w-full rounded-full px-4 py-3 text-sm font-semibold disabled:opacity-50"
                : "w-full rounded-full border border-[#c6a76d]/60 px-4 py-3 text-sm font-semibold text-[#c6a76d] transition hover:bg-[#c6a76d]/10 disabled:opacity-50"
            }
          >
            {loading === "express"
              ? "Redirection..."
              : "Créer mon compte Stripe ↗"}
          </button>
        </div>
      </div>

      {feedback}

      <div className="mt-6 flex items-center justify-center gap-2">
        <span className="text-xs text-zinc-500">
          Connexion sécurisée par
        </span>
        <span className="text-lg font-bold tracking-tight text-[#958dff]">
          stripe
        </span>
      </div>
    </section>
  );
}
