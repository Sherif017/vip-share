import type { Metadata } from "next";

import PreinscriptionForm from "./PreinscriptionForm";

export const metadata: Metadata = {
  title: "Quel club veux-tu voir sur K-RÉ ?",
  description:
    "Dis-nous où tu sors. On te prévient quand ce club rejoint K-RÉ.",
  openGraph: {
    title: "Quel club veux-tu voir sur K-RÉ ?",
    description:
      "Dis-nous où tu sors. On te prévient quand ce club rejoint K-RÉ.",
    type: "website",
  },
};

export default async function PreinscriptionPage({
  searchParams,
}: {
  searchParams: Promise<{ src?: string; utm_source?: string }>;
}) {
  const query = await searchParams;

  return (
    <main className="kre-customer min-h-screen bg-black text-white">
      <section className="mx-auto max-w-xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="eyebrow text-champagne">Bientôt dans ta ville</p>

        <h1 className="mt-3 font-display text-4xl leading-tight text-cream sm:text-5xl">
          Quel club veux-tu voir sur K-RÉ ?
        </h1>

        <p className="mt-4 text-base leading-7 text-muted">
          Dis-nous où tu sors. On te prévient quand ce club rejoint K-RÉ,
          rien d&apos;autre.
        </p>

        <PreinscriptionForm source={query.src ?? query.utm_source ?? null} />
      </section>
    </main>
  );
}
