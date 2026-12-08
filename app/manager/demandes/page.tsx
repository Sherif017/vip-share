import Link from "next/link";
import { redirect } from "next/navigation";

import {
  ClubRequestEraseForm,
  ClubRequestStatusButton,
} from "@/components/manager/ClubRequestActions";
import { getAdminAccess } from "@/lib/admin-access";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RequestRow = {
  city: string;
  club_name: string;
  city_key: string;
  club_key: string;
  status: "new" | "contacted";
  created_at: string;
};

type Group = {
  cityKey: string;
  clubKey: string;
  city: string;
  club: string;
  count: number;
  last: string;
  status: "new" | "contacted";
};

function mostCommon(values: string[]) {
  const counts = new Map<string, number>();

  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

export default async function ClubRequestsPage() {
  const access = await getAdminAccess();

  if (!access) {
    redirect("/login");
  }

  if (!access.isManager) {
    redirect("/admin");
  }

  const { data, error } = await supabaseAdmin
    .from("club_requests")
    .select("city, club_name, city_key, club_key, status, created_at")
    .order("created_at", { ascending: false })
    .limit(20000);

  if (error) {
    console.error("club_requests : lecture impossible", error.code);
  }

  const rows = (data ?? []) as RequestRow[];
  const byGroup = new Map<string, RequestRow[]>();

  for (const row of rows) {
    const key = `${row.city_key}|${row.club_key}`;
    byGroup.set(key, [...(byGroup.get(key) ?? []), row]);
  }

  const groups: Group[] = [...byGroup.values()]
    .map((items) => ({
      cityKey: items[0].city_key,
      clubKey: items[0].club_key,
      city: mostCommon(items.map((item) => item.city)),
      club: mostCommon(items.map((item) => item.club_name)),
      count: items.length,
      last: items[0].created_at,
      status: items.every((item) => item.status === "contacted")
        ? ("contacted" as const)
        : ("new" as const),
    }))
    .sort((a, b) => b.count - a.count);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <p className="text-xs uppercase tracking-[0.2em] text-[#D8B56A]">
        Pré-inscription
      </p>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">
          Demandes de clubs
        </h1>

        <div className="flex gap-2">
          <Link
            href="/pre-inscription"
            className="rounded-full border border-white/15 px-4 py-2 text-sm transition hover:border-white/30"
          >
            Voir la page publique
          </Link>
          <a
            href="/api/manager/club-requests/export"
            className="rounded-full border border-white/15 px-4 py-2 text-sm transition hover:border-white/30"
          >
            Exporter en CSV
          </a>
        </div>
      </div>

      <p className="mt-3 text-sm text-[#C0BBB1]">
        {rows.length} demande(s) pour {groups.length} club(s). Les écritures
        proches (accents, majuscules, articles) sont regroupées.
      </p>

      {error && (
        <p className="mt-4 text-sm text-red-300">
          Lecture impossible pour le moment.
        </p>
      )}

      <div className="mt-6 overflow-x-auto rounded-2xl border border-white/10">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead className="text-[#8D897F]">
            <tr>
              <th className="px-4 py-3 font-normal">Ville</th>
              <th className="px-4 py-3 font-normal">Club</th>
              <th className="px-4 py-3 font-normal">Demandes</th>
              <th className="px-4 py-3 font-normal">Dernière</th>
              <th className="px-4 py-3 font-normal">Statut</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#8D897F]">
                  Aucune demande pour le moment.
                </td>
              </tr>
            )}

            {groups.map((group) => (
              <tr
                key={`${group.cityKey}|${group.clubKey}`}
                className="border-t border-white/10"
              >
                <td className="px-4 py-3">{group.city}</td>
                <td className="px-4 py-3">{group.club}</td>
                <td className="px-4 py-3 font-semibold text-[#D8B56A]">
                  {group.count}
                </td>
                <td className="px-4 py-3 text-[#C0BBB1]">
                  {new Date(group.last).toLocaleDateString("fr-FR")}
                </td>
                <td className="px-4 py-3">
                  <ClubRequestStatusButton
                    cityKey={group.cityKey}
                    clubKey={group.clubKey}
                    status={group.status}
                  />
                  <span className="ml-2 text-xs text-[#8D897F]">
                    {group.status === "contacted" ? "Contacté" : "À contacter"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="mt-10 rounded-2xl border border-white/10 p-5">
        <h2 className="text-lg font-semibold">Droit à l&apos;effacement</h2>
        <p className="mt-2 text-sm text-[#C0BBB1]">
          Si une personne demande la suppression de ses données, supprime ici
          toutes ses demandes. Action irréversible.
        </p>
        <div className="mt-4">
          <ClubRequestEraseForm />
        </div>
      </section>
    </main>
  );
}
