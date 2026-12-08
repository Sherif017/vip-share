/**
 * "Rejoins ma table" — shareable invitation link to a VIP table.
 *
 * The link points to the public event page with ?table=<offer id>. It only
 * exposes what the event page already shows publicly (event, club, table
 * number, seats left). It never contains or reveals who is on the table.
 */

export const SITE_URL = "https://www.k-re.org";

export function tableInvitePath(eventSlug: string, offerId: string) {
  return `/events/${encodeURIComponent(eventSlug)}?table=${encodeURIComponent(
    offerId
  )}`;
}

/** Link used when sharing; utm_* lets us see later which channel works. */
export function tableInviteUrl(
  origin: string,
  eventSlug: string,
  offerId: string
) {
  return `${origin}${tableInvitePath(eventSlug, offerId)}&utm_source=share&utm_medium=table_invite`;
}

export function seatsLeftLabel(remaining: number) {
  return remaining === 1
    ? "1 place restante"
    : `${remaining} places restantes`;
}

export function tableInviteMessage({
  eventName,
  clubName,
  tableNumber,
  remaining,
  url,
}: {
  eventName: string;
  clubName: string;
  tableNumber: string;
  remaining: number;
  url: string;
}) {
  return `Rejoins ma table VIP K-RÉ ${tableNumber} — ${eventName} (${clubName}). ${seatsLeftLabel(
    remaining
  )} : ${url}`;
}
