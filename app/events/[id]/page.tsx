import {
  eventHasStarted,
  eventIsOver,
} from "@/lib/event-time";
import Link from "next/link";
import TableNotFullNotice from "@/components/TableNotFullNotice";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { SITE_URL, seatsLeftLabel, tableInvitePath } from "@/lib/table-invite";

import { supabase } from "@/lib/supabase";

type Club = { name: string; city: string; address: string | null };
type VipOffer = {
  id: string;
  table_number: string;
  total_table_price: number;
  capacity: number;
  confirmation_threshold: number;
  price_per_person: number;
  deposit_per_person: number;
  remaining_per_person: number;
  spots_reserved: number;
  booking_deadline: string | null;
  status: string | null;
};
type EventItem = {
  id: string;
  slug: string;
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  music: string | null;
  image_url: string | null;
  table_map_url: string | null;
  clubs: Club | Club[] | null;
  vip_offers: VipOffer[] | null;
};

function money(value: number) {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
}

function decodeSlug(id: string) {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/**
 * Aperçu de lien pour « Rejoins ma table » (WhatsApp, iMessage, Instagram…).
 * Sans ?table=, on garde les métadonnées par défaut du site. Seules des
 * informations déjà publiques sont exposées (soirée, club, places restantes).
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ table?: string }>;
}): Promise<Metadata> {
  const { table } = await searchParams;
  if (!table) return {};

  const slug = decodeSlug((await params).id);
  const { data } = await supabase
    .from("events")
    .select("slug, name, image_url, clubs (name, city), vip_offers (id, table_number, capacity, spots_reserved)")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();

  if (!data) return {};

  const club = Array.isArray(data.clubs) ? data.clubs[0] : data.clubs;
  const offer = (data.vip_offers ?? []).find((item: { id: string }) => item.id === table);
  if (!club || !offer) return {};

  const remaining = Math.max(Number(offer.capacity) - Number(offer.spots_reserved), 0);
  const title = `Rejoins ma table K-RÉ ${offer.table_number} — ${data.name}`;
  const description =
    remaining > 0
      ? `${club.name}, ${club.city} · ${seatsLeftLabel(remaining)}. Réserve ta place à ma table.`
      : `${club.name}, ${club.city} · Cette table est complète.`;

  return {
    title,
    description,
    robots: { index: false, follow: true },
    openGraph: {
      title,
      description,
      type: "website",
      url: `${SITE_URL}${tableInvitePath(data.slug, offer.id)}`,
      images: data.image_url ? [data.image_url] : undefined,
    },
  };
}

export default async function EventPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ table?: string }>;
}) {
  const { id } = await params;
  const { table: invitedTableId } = await searchParams;

  // Next.js peut transmettre un segment déjà décodé ou encodé.
  // Les anciens slugs contenant des espaces et accents restent valides.
  let eventSlug = id;
  try {
    eventSlug = decodeURIComponent(id);
  } catch {
    // Conserver la valeur d'origine si l'encodage est invalide.
  }

  const { data, error } = await supabase.from("events").select(`
    id, slug, name, event_date, start_time, end_time, music, image_url, table_map_url,
    clubs (name, city, address),
    vip_offers (id, table_number, total_table_price, capacity, confirmation_threshold, price_per_person, deposit_per_person, remaining_per_person, spots_reserved, booking_deadline, status)
  `).eq("slug", eventSlug).eq("status", "published").single();

  if (error || !data) {
    console.error("Erreur chargement événement :", {
      slug: eventSlug,
      code: error?.code,
      message: error?.message,
    });

    if (error && error.code !== "PGRST116") {
      throw new Error("Impossible de charger la soirée.");
    }

    notFound();
  }

  const event = data as EventItem;

  if (
    eventIsOver({
      eventDate:
        event.event_date,
      startTime:
        event.start_time,
      endTime:
        event.end_time,
    })
  ) {
    notFound();
  }

  const reservationsClosed =
    eventHasStarted({
      eventDate:
        event.event_date,
      startTime:
        event.start_time,
      endTime:
        event.end_time,
    });

  const club = Array.isArray(event.clubs) ? event.clubs[0] : event.clubs;
  const offers = [...(event.vip_offers ?? [])].sort((a, b) => a.table_number.localeCompare(b.table_number, "fr", { numeric: true }));
  if (!club || offers.length === 0) notFound();

  const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${event.event_date}T12:00:00`));
  const now = new Date().getTime();

  const invitedOffer = invitedTableId
    ? offers.find((offer) => offer.id === invitedTableId)
    : undefined;
  const invitedRemaining = invitedOffer
    ? Math.max(Number(invitedOffer.capacity) - Number(invitedOffer.spots_reserved), 0)
    : 0;
  const invitedAvailable =
    !!invitedOffer &&
    invitedRemaining > 0 &&
    !reservationsClosed &&
    !(invitedOffer.booking_deadline
      ? new Date(invitedOffer.booking_deadline).getTime() <= now
      : false);

  return (
    <main className="bg-ink">
      <div className="mx-auto max-w-7xl px-5 py-6 sm:px-8 sm:py-10 lg:px-10">
        <Link href="/events" className="inline-flex text-sm text-muted transition hover:text-cream">← Explorer les soirées</Link>

        <section className="relative mt-5 overflow-hidden rounded-[1.5rem] bg-surface ring-1 ring-inset ring-white/[0.08] sm:mt-7" aria-labelledby="event-title">
          <div className="relative aspect-[16/10] min-h-[23rem] sm:aspect-[16/8] lg:min-h-[31rem]">
            {event.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={event.image_url} alt={event.name} className="h-full w-full object-cover" />
            ) : <div className="image-fallback h-full w-full" aria-hidden="true" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/25 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8 lg:p-10">
              <p className="eyebrow text-champagne-light">{date} · {event.start_time.slice(0, 5)}–{event.end_time.slice(0, 5)}</p>
              <h1 id="event-title" className="mt-3 font-display text-4xl leading-none tracking-[-0.03em] text-cream sm:text-6xl">{club.name}</h1>
              <p className="mt-2 text-base text-white/75 sm:text-lg">{club.city.toUpperCase()} · {event.name}</p>
            </div>
          </div>
        </section>

        <section className="mt-5 flex flex-wrap gap-x-7 gap-y-3 border-b border-white/[0.08] pb-5 text-sm text-muted" aria-label="Détails de la soirée">
          {event.music && <InfoItem label="Musique" value={event.music} />}
          <InfoItem label="Date" value={date} />
          <InfoItem label="Horaires" value={`${event.start_time.slice(0, 5)}–${event.end_time.slice(0, 5)}`} />
          {club.address && <InfoItem label="Adresse" value={club.address} />}
        </section>

        {invitedOffer && (
          <section
            className="mt-6 rounded-[1.25rem] bg-surface p-5 ring-1 ring-inset ring-champagne/60 sm:p-6"
            aria-labelledby="invite-title"
          >
            <p className="eyebrow text-champagne">Invitation</p>
            <h2 id="invite-title" className="mt-2 font-display text-2xl text-cream">
              On t&apos;invite à rejoindre la table K-RÉ {invitedOffer.table_number}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              {invitedAvailable
                ? `${seatsLeftLabel(invitedRemaining)} · ${money(Number(invitedOffer.price_per_person))} € par personne. Tu règles uniquement ta place, en ligne.`
                : "Cette table n'est plus disponible. Découvre les autres tables de la soirée ci-dessous."}
            </p>
            {invitedAvailable && (
              <Link
                href={`/booking/${encodeURIComponent(event.slug)}?table=${invitedOffer.id}`}
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-champagne px-6 text-sm font-semibold text-ink transition hover:bg-champagne-light"
              >
                Rejoindre cette table <span className="ml-2" aria-hidden="true">→</span>
              </Link>
            )}
          </section>
        )}

        {event.table_map_url && (
          <section className="mt-9" aria-labelledby="map-title">
            <div className="flex items-baseline justify-between gap-4"><h2 id="map-title" className="font-display text-2xl text-cream">Plan du club</h2><span className="text-xs text-muted">Repères des tables</span></div>
            <div className="mt-4 max-h-[30rem] overflow-hidden rounded-[1.25rem] bg-surface p-3 ring-1 ring-inset ring-white/[0.07]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={event.table_map_url} alt="Plan du club" className="mx-auto max-h-[28rem] w-full object-contain" />
            </div>
          </section>
        )}

        <section className="mt-10" aria-labelledby="tables-title">
          <div className="flex items-end justify-between gap-4">
            <div><p className="eyebrow text-champagne">Ta place</p><h2 id="tables-title" className="mt-2 font-display text-3xl text-cream">Tables disponibles</h2></div>
            <p className="hidden text-sm text-muted sm:block">Réserve uniquement les places dont tu as besoin.</p>
          </div>
          <TableNotFullNotice variant="card" />
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {offers.map((offer) => {
              const capacity = Number(offer.capacity);
              const reserved = Number(offer.spots_reserved);
              const remaining = Math.max(capacity - reserved, 0);
              const full = remaining === 0;
              const deadlinePassed = offer.booking_deadline ? new Date(offer.booking_deadline).getTime() <= now : false;
              const available =
                !full &&
                !deadlinePassed &&
                !reservationsClosed;
              const percentage = capacity > 0 ? Math.min((reserved / capacity) * 100, 100) : 0;
              return (
                <article key={offer.id} className={`rounded-[1.2rem] bg-surface p-4 ring-1 ring-inset transition hover:bg-[#151515] sm:p-5 ${offer.id === invitedOffer?.id ? "ring-champagne/70" : "ring-white/[0.07]"}`}>
                  <div className="flex items-start justify-between gap-4"><div><p className="eyebrow">K-RÉ</p><h3 className="mt-1 font-display text-2xl text-cream">{offer.table_number}</h3></div><p className="text-right text-sm text-muted">{remaining}/{capacity}<br /><span className="text-xs">places libres</span></p></div>
                  <div className="mt-5 flex items-end justify-between gap-4"><div><p className="text-xs uppercase tracking-[0.14em] text-muted">Prix / personne</p><p className="mt-1 text-2xl font-semibold text-cream">{money(Number(offer.price_per_person))} €</p></div><p className="text-right text-xs text-muted">Deposit {money(Number(offer.deposit_per_person))} €<br />puis {money(Number(offer.remaining_per_person))} €</p></div>
                  <div className="mt-4 h-1 overflow-hidden rounded-full bg-[#111111]/[0.08]" aria-label={`${reserved} places réservées sur ${capacity}`}><div className="h-full rounded-full bg-champagne" style={{ width: `${percentage}%` }} /></div>
                  {available ? <Link href={`/booking/${encodeURIComponent(event.slug)}?table=${offer.id}`} className="mt-5 flex min-h-11 items-center justify-center rounded-full bg-champagne px-5 text-sm font-semibold text-ink transition hover:bg-champagne-light">Réserver ma place <span className="ml-2" aria-hidden="true">→</span></Link> : <span className="mt-5 flex min-h-11 items-center justify-center rounded-full bg-[#111111]/[0.07] text-sm text-muted">{deadlinePassed || reservationsClosed ? "Réservations terminées" : "Complet"}</span>}
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[0.65rem] uppercase tracking-[0.15em] text-muted">{label}</p><p className="mt-1 text-cream">{value}</p></div>;
}
