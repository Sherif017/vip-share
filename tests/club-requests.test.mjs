import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);

function load(path, dependencies = {}, calls = []) {
  const source = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  runInNewContext(source, {
    module: loaded, exports: loaded.exports,
    require: (name) => {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    Response, Request, Date, Set, Map, JSON, String, Number, Boolean, Array, Object, RegExp,
    console: { error(...args) { calls.push(["error", ...args]); }, info() {} },
  }, { filename: path });
  return loaded.exports;
}

const lib = load("lib/club-requests.ts");

const good = { city: " Paris ", club: "L'Arc", email: " Moi@Exemple.COM ", consent: true, website: "", source: "tiktok" };

test("1. validation: valid request is normalized", () => {
  const result = lib.validateClubRequest(good);
  assert.equal(result.ok, true);
  assert.equal(result.value.email, "moi@exemple.com");
  assert.equal(result.value.city, "Paris");
  assert.equal(result.value.source, "tiktok");
});

test("2. validation: free text for city and club, but required fields enforced", () => {
  assert.equal(lib.validateClubRequest({ ...good, city: "" }).ok, false);
  assert.equal(lib.validateClubRequest({ ...good, club: "   " }).ok, false);
  assert.equal(lib.validateClubRequest({ ...good, email: "pas-un-email" }).ok, false);
  assert.equal(lib.validateClubRequest({ ...good, consent: false }).ok, false);
  assert.equal(lib.validateClubRequest({ ...good, consent: "true" }).ok, false);
  assert.equal(lib.validateClubRequest(null).ok, false);
});

test("3. validation: lengths are capped and control characters removed", () => {
  const long = lib.validateClubRequest({ ...good, club: "x".repeat(500) });
  assert.equal(long.ok, true);
  assert.equal(long.value.club.length, 120);
  const dirty = lib.validateClubRequest({ ...good, club: "Le\u0000 Club\n\tA" });
  assert.equal(dirty.value.club, "Le Club A");
});

test("4. normalizeKey groups accents, case, punctuation and articles", () => {
  assert.equal(lib.normalizeKey("L'Arc"), lib.normalizeKey("le arc"));
  assert.equal(lib.normalizeKey("L'Arc"), lib.normalizeKey("ARC"));
  assert.equal(lib.normalizeKey("Café de Paris"), lib.normalizeKey("cafe  PARIS"));
  assert.notEqual(lib.normalizeKey("Medellin"), lib.normalizeKey("Shadow"));
  assert.equal(lib.normalizeKey("!!!"), "");
});

test("5. source is whitelisted", () => {
  assert.equal(lib.cleanSource("tiktok"), "tiktok");
  assert.equal(lib.cleanSource("<script>"), null);
  assert.equal(lib.cleanSource("x".repeat(80)), null);
  assert.equal(lib.cleanSource(5), null);
});

test("6. csv cells are quoted and protected from formula injection", () => {
  assert.equal(lib.csvCell('a "b"'), '"a ""b"""');
  assert.equal(lib.csvCell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(lib.csvCell("@cmd"), `"'@cmd"`);
  assert.equal(lib.csvCell(null), '""');
});

function makeSupabase({ existingCount = 0, demandCount = 1, failInsert = false } = {}) {
  const state = { upserts: [], queries: [] };
  const builder = (kind) => {
    const q = { kind, filters: {} };
    q.select = () => q;
    q.eq = (column, value) => { q.filters[column] = value; return q; };
    q.then = (resolve) => {
      state.queries.push(q);
      const count = "email" in q.filters ? existingCount : demandCount;
      resolve({ data: null, error: null, count });
    };
    return q;
  };
  return {
    state,
    client: {
      from(table) {
        assert.equal(table, "club_requests");
        return {
          select: (...args) => builder("select").select(...args),
          upsert: async (row, options) => {
            state.upserts.push({ row, options });
            return { error: failInsert ? { code: "XX000" } : null };
          },
        };
      },
    },
  };
}

function loadRoute(supabase, logs) {
  return load("app/api/club-requests/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/club-requests": lib,
    "@/lib/supabase-admin": { supabaseAdmin: supabase.client },
  }, logs);
}

function post(route, body) {
  return route.POST(new Request("http://localhost/api/club-requests", {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
  }));
}

test("7. route: valid request is stored with normalized keys, email never echoed", async () => {
  const supabase = makeSupabase({ demandCount: 2 });
  const route = loadRoute(supabase, []);
  const response = await post(route, good);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.equal(data.demandCount, null, "count hidden below the public threshold");
  assert.equal(JSON.stringify(data).includes("exemple"), false);
  assert.equal(supabase.state.upserts.length, 1);
  const { row, options } = supabase.state.upserts[0];
  assert.equal(row.email, "moi@exemple.com");
  assert.equal(row.club_key, lib.normalizeKey("L'Arc"));
  assert.equal(options.onConflict, "email,city_key,club_key");
  assert.equal(options.ignoreDuplicates, true);
});

test("8. route: demand count is only returned from the public threshold", async () => {
  const supabase = makeSupabase({ demandCount: 12 });
  const data = await (await post(loadRoute(supabase, []), good)).json();
  assert.equal(data.demandCount, 12);
});

test("9. route: honeypot is silently accepted without storing anything", async () => {
  const supabase = makeSupabase();
  const response = await post(loadRoute(supabase, []), { ...good, website: "http://spam" });
  assert.equal(response.status, 200);
  assert.equal(supabase.state.upserts.length, 0);
  assert.equal(supabase.state.queries.length, 0);
});

test("10. route: invalid input is rejected with 400 and nothing stored", async () => {
  const supabase = makeSupabase();
  const response = await post(loadRoute(supabase, []), { ...good, consent: false });
  assert.equal(response.status, 400);
  assert.equal(supabase.state.upserts.length, 0);
});

test("11. route: per-email cap returns 429", async () => {
  const supabase = makeSupabase({ existingCount: 10 });
  const response = await post(loadRoute(supabase, []), good);
  assert.equal(response.status, 429);
  assert.equal(supabase.state.upserts.length, 0);
});

test("12. route: database failure returns 500 without leaking details", async () => {
  const logs = [];
  const supabase = makeSupabase({ failInsert: true });
  const response = await post(loadRoute(supabase, logs), good);
  const data = await response.json();
  assert.equal(response.status, 500);
  assert.equal(JSON.stringify(data).includes("XX000"), false);
  assert.ok(logs.length > 0);
});

test("13. migration: private table, additive, no public access", () => {
  const sql = readFileSync("supabase/migrations/20261208220000_club_requests.sql", "utf8");
  assert.match(sql, /create table if not exists public\.club_requests/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.club_requests from anon, authenticated/);
  assert.doesNotMatch(sql, /drop (table|column|function)/i);
  assert.match(sql, /unique \(email, city_key, club_key\)/);
});

test("14. manager surfaces are manager-only; public page links are wired", () => {
  for (const file of [
    "app/api/manager/club-requests/route.ts",
    "app/api/manager/club-requests/export/route.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /access\.isManager/, file);
  }
  assert.match(readFileSync("app/manager/demandes/page.tsx", "utf8"), /access\.isManager/);
  assert.match(readFileSync("app/page.tsx", "utf8"), /href="\/pre-inscription"/);
  assert.match(readFileSync("app/manager/layout.tsx", "utf8"), /href="\/manager\/demandes"/);
  assert.match(readFileSync("app/privacy/page.tsx", "utf8"), /Demandes de clubs/);
});

test("15. proxy: pre-registration and contact pages are public (no login redirect)", () => {
  const proxy = readFileSync("lib/supabase/proxy.ts", "utf8");
  assert.match(proxy, /isPath\("\/pre-inscription"\)/);
  assert.match(proxy, /isPath\("\/contact"\)/);
  // The manager surfaces stay behind login.
  assert.doesNotMatch(proxy, /isPath\("\/manager/);
});
