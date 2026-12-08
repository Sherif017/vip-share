import Link from "next/link";

import {
  TABLE_NOT_FULL_ANCHOR,
  TABLE_NOT_FULL_INTRO,
  TABLE_NOT_FULL_OPTIONS,
  TABLE_NOT_FULL_OUTCOME,
  TABLE_NOT_FULL_SHORT,
  TABLE_NOT_FULL_TITLE,
} from "@/lib/table-not-full-copy";

type Variant = "card" | "compact" | "next-steps";

/**
 * Explains what happens when a shared table is not full.
 * - card: event page, before the customer picks a table
 * - compact: checkout, right before the payment button
 * - next-steps: confirmation page, "et ensuite ?"
 */
export default function TableNotFullNotice({
  variant = "card",
}: {
  variant?: Variant;
}) {
  if (variant === "compact") {
    return (
      <p className="mt-7 rounded-xl border border-zinc-800 p-4 text-sm leading-6 text-zinc-400">
        {TABLE_NOT_FULL_SHORT}{" "}
        <Link
          href={TABLE_NOT_FULL_ANCHOR}
          target="_blank"
          className="text-white underline underline-offset-4 hover:text-zinc-300"
        >
          En savoir plus
        </Link>
      </p>
    );
  }

  if (variant === "next-steps") {
    return (
      <section
        className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950 p-6"
        aria-labelledby="table-not-full-title"
      >
        <p className="text-xs uppercase tracking-wider text-zinc-500">
          Et ensuite ?
        </p>

        <h2
          id="table-not-full-title"
          className="mt-2 text-lg font-semibold"
        >
          {TABLE_NOT_FULL_TITLE}
        </h2>

        <p className="mt-3 text-sm leading-6 text-zinc-400">
          {TABLE_NOT_FULL_INTRO}
        </p>

        <p className="mt-3 text-sm leading-6 text-zinc-300">
          {TABLE_NOT_FULL_OUTCOME}
        </p>

        <Link
          href={TABLE_NOT_FULL_ANCHOR}
          className="mt-4 inline-block text-sm text-white underline underline-offset-4 hover:text-zinc-300"
        >
          En savoir plus
        </Link>
      </section>
    );
  }

  return (
    <section
      className="mt-5 rounded-[1.2rem] bg-surface p-5 ring-1 ring-inset ring-champagne/30 sm:p-6"
      aria-labelledby="table-not-full-title"
    >
      <p className="eyebrow text-champagne">Bon à savoir</p>

      <h3
        id="table-not-full-title"
        className="mt-2 font-display text-2xl text-cream"
      >
        {TABLE_NOT_FULL_TITLE}
      </h3>

      <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
        {TABLE_NOT_FULL_INTRO}
      </p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-3">
        {TABLE_NOT_FULL_OPTIONS.map((option) => (
          <li
            key={option.title}
            className="rounded-xl bg-[#111111] p-4 ring-1 ring-inset ring-white/[0.07]"
          >
            <p className="text-sm font-semibold text-cream">
              {option.title}
            </p>
            <p className="mt-1 text-sm leading-6 text-muted">
              {option.text}
            </p>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-sm font-medium text-cream">
        {TABLE_NOT_FULL_OUTCOME}
      </p>

      <Link
        href={TABLE_NOT_FULL_ANCHOR}
        className="mt-3 inline-block text-sm text-champagne underline underline-offset-4 hover:text-champagne-light"
      >
        Voir les conditions
      </Link>
    </section>
  );
}
