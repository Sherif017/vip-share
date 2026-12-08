import { NextResponse } from "next/server";

import { getAdminAccess } from "@/lib/admin-access";
import { csvCell } from "@/lib/club-requests";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function GET() {
  const access = await getAdminAccess();

  if (!access) {
    return NextResponse.json(
      { success: false, error: "Utilisateur non connecté." },
      { status: 401 }
    );
  }

  if (!access.isManager) {
    return NextResponse.json(
      { success: false, error: "Accès réservé à K-RÉ." },
      { status: 403 }
    );
  }

  const { data, error } = await supabaseAdmin
    .from("club_requests")
    .select("city, club_name, email, status, source, created_at")
    .order("created_at", { ascending: false })
    .limit(20000);

  if (error) {
    console.error("club_requests : export impossible", error.code);
    return NextResponse.json(
      { success: false, error: "Export impossible." },
      { status: 500 }
    );
  }

  const header = ["ville", "club", "email", "statut", "source", "date"];
  const lines = [header.map(csvCell).join(",")];

  for (const row of data ?? []) {
    lines.push(
      [row.city, row.club_name, row.email, row.status, row.source, row.created_at]
        .map(csvCell)
        .join(",")
    );
  }

  return new NextResponse(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="demandes-clubs.csv"',
      "Cache-Control": "no-store",
    },
  });
}
