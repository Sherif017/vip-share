import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

/*
 * Tests du parcours d'activation Stripe d'un organisateur :
 *   - route d'onboarding (compte K-RÉ, pays, remplacement d'un compte) ;
 *   - route d'actualisation du statut ;
 *   - publication d'une soirée sans Stripe.
 *
 * Même principe que le reste de la suite : les vraies routes sont
 * chargées, seules Stripe et la base sont simulées.
 */

const CLUB_ID = "22222222-2222-4222-8222-222222222222";
const EVENT_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_ID = "acct_testclub";

const PURE_MODULES = {
  "@/lib/stripe-account-status": "lib/stripe-account-status.ts",
  "@/lib/stripe-mode": "lib/stripe-mode.ts",
};

function loadModule(file, dependencies = {}, env = {}) {
  const transpiled = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const loaded = { exports: {} };
  const pureCache = {};

  runInNewContext(
    transpiled,
    {
      module: loaded,
      exports: loaded.exports,
      require(name) {
        if (name === "server-only") return {};
        if (Object.hasOwn(dependencies, name)) return dependencies[name];
        if (Object.hasOwn(PURE_MODULES, name)) {
          pureCache[name] ??= loadModule(PURE_MODULES[name], {}, env);
          return pureCache[name];
        }
        throw new Error(`Unexpected dependency: ${name}`);
      },
      process: { env: { ...env } },
      URL,
      Request,
      Response,
      Headers,
      Error,
      Date,
      Intl,
      console: { error() {}, warn() {}, info() {}, log() {} },
    },
    { filename: file }
  );

  return loaded.exports;
}

const nextServer = {
  NextResponse: {
    json(body, options = {}) {
      return Response.json(body, options);
    },
  },
};

function fullAccess(overrides = {}) {
  return {
    userId: USER_ID,
    isManager: false,
    managedClubIds: [CLUB_ID],
    canManageAnyClub: true,
    ...overrides,
  };
}

// ---------------------------------------------------------------------
// Faux Supabase : un seul club en mémoire
// ---------------------------------------------------------------------

function makeDb(initial = {}, { resetError = null, selectError = null } = {}) {
  const club = {
    id: CLUB_ID,
    name: "Club Test",
    stripe_account_id: null,
    stripe_connection_type: null,
    stripe_charges_enabled: false,
    stripe_payouts_enabled: false,
    stripe_onboarding_status: "not_started",
    stripe_account_updated_at: null,
    stripe_oauth_revoked_at: null,
    stripe_oauth_connected_at: null,
    commission_bps: 1500,
    ...initial,
  };

  const calls = { rpc: [], updates: [] };

  const db = {
    from(table) {
      assert.equal(table, "clubs");

      const filters = [];
      let payload = null;

      const query = {
        select() {
          return query;
        },
        eq(column, value) {
          filters.push([column, value]);
          return query;
        },
        is(column, value) {
          filters.push([column, value]);
          return query;
        },
        update(data) {
          payload = data;
          calls.updates.push(data);
          return query;
        },
        async maybeSingle() {
          if (selectError) return { data: null, error: selectError };

          if (payload) {
            Object.assign(club, payload);
            return { data: { id: club.id, name: club.name }, error: null };
          }

          return { data: { ...club }, error: null };
        },
        async single() {
          if (payload) Object.assign(club, payload);
          return { data: { ...club }, error: null };
        },
        then(resolve) {
          if (payload) Object.assign(club, payload);
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
      };

      return query;
    },

    async rpc(name, args) {
      calls.rpc.push({ name, args });

      if (name === "reset_club_stripe_connection") {
        if (resetError) return { data: null, error: resetError };

        Object.assign(club, {
          stripe_account_id: null,
          stripe_connection_type: null,
          stripe_charges_enabled: false,
          stripe_payouts_enabled: false,
          stripe_onboarding_status: "not_started",
        });

        return { data: { success: true, reset: true }, error: null };
      }

      throw new Error(`Unexpected RPC: ${name}`);
    },
  };

  return { db, club, calls };
}

function makeStripe({
  accountType = "express",
  createError = null,
  retrieveError = null,
  retrieved = {},
} = {}) {
  const calls = { create: [], links: [], retrieve: [] };

  const stripe = {
    accounts: {
      async create(params) {
        calls.create.push(params);
        if (createError) throw createError;
        return { id: "acct_newexpress" };
      },
      async retrieve(id) {
        calls.retrieve.push(id);
        if (retrieveError) throw retrieveError;
        return {
          id,
          country: "FR",
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          controller: { stripe_dashboard: { type: accountType } },
          capabilities: { transfers: "inactive" },
          requirements: {
            currently_due: ["external_account"],
            past_due: [],
            eventually_due: [],
            pending_verification: [],
            disabled_reason: "requirements.past_due",
          },
          ...retrieved,
        };
      },
    },
    accountLinks: {
      async create(params) {
        calls.links.push(params);
        return { url: "https://connect.stripe.test/onboarding" };
      },
    },
  };

  return { stripe, calls };
}

// ---------------------------------------------------------------------
// Route d'onboarding
// ---------------------------------------------------------------------

function onboardingHarness({
  access = fullAccess(),
  club = {},
  dbOptions = {},
  stripeOptions = {},
  email = "orga@example.test",
} = {}) {
  const database = makeDb(club, dbOptions);
  const stripeSide = makeStripe(stripeOptions);

  const connect = loadModule("lib/stripe-connect.ts", {
    "@/lib/stripe": { stripe: stripeSide.stripe },
    "@/lib/supabase-admin": { supabaseAdmin: database.db },
  });

  const route = loadModule("app/api/admin/clubs/[id]/stripe-onboarding/route.ts", {
    "next/server": nextServer,
    "@/lib/stripe": { stripe: stripeSide.stripe },
    "@/lib/supabase-admin": { supabaseAdmin: database.db },
    "@/lib/stripe-connect": connect,
    "@/lib/admin-access": {
      getAdminAccess: async () => access,
      canManageClub: (a, id) => a.isManager || a.managedClubIds.includes(id),
    },
    "@/lib/supabase/server": {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: { email } } }) },
      }),
    },
  });

  async function post(body) {
    return route.POST(
      new Request(`https://www.k-re.org/api/admin/clubs/${CLUB_ID}/stripe-onboarding`, {
        method: "POST",
        ...(body === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
      }),
      { params: Promise.resolve({ id: CLUB_ID }) }
    );
  }

  return { post, ...database, stripe: stripeSide.calls };
}

test("1. Onboarding : non authentifie ou non autorise = refus", async () => {
  const anonymous = onboardingHarness({ access: null });
  assert.equal((await anonymous.post()).status, 401);

  const stranger = onboardingHarness({
    access: fullAccess({ managedClubIds: [] }),
  });
  assert.equal((await stranger.post()).status, 403);

  assert.equal(stranger.stripe.create.length, 0);
});

test("2. Nouveau compte : France par defaut, email deja connu, lien de reprise", async () => {
  const h = onboardingHarness();
  const response = await h.post();

  assert.equal(response.status, 200);
  assert.equal((await response.json()).url, "https://connect.stripe.test/onboarding");

  assert.equal(h.stripe.create.length, 1);
  assert.equal(h.stripe.create[0].country, "FR");
  assert.equal(h.stripe.create[0].email, "orga@example.test");

  // Retour et reprise ramenent a l'espace organisateur.
  const link = h.stripe.links[0];
  assert.equal(new URL(link.return_url).pathname, "/admin");
  assert.equal(new URL(link.refresh_url).searchParams.get("stripe"), "refresh");
  assert.equal(new URL(link.return_url).searchParams.get("club_id"), CLUB_ID);
});

test("3. Pays de l'EEE accepte, pays hors zone refuse avant tout appel Stripe", async () => {
  for (const country of ["BE", "DE", "es", "CH", "GB"]) {
    const h = onboardingHarness();
    assert.equal((await h.post({ country })).status, 200, country);
    assert.equal(h.stripe.create[0].country, country.toUpperCase());
  }

  for (const country of ["US", "MA", "ZZ", ""]) {
    const h = onboardingHarness();
    const response = await h.post({ country });

    // « » retombe sur la France ; les autres sont refuses.
    if (country === "") {
      assert.equal(response.status, 200);
    } else {
      assert.equal(response.status, 400, country);
      assert.equal(h.stripe.create.length, 0, country);
    }
  }
});

test("4. Inscription deja commencee : on la reprend, aucun second compte", async () => {
  const h = onboardingHarness({
    club: {
      stripe_account_id: "acct_existing",
      stripe_onboarding_status: "pending",
    },
  });

  assert.equal((await h.post()).status, 200);
  assert.equal(h.stripe.create.length, 0);
  assert.equal(h.stripe.links[0].account, "acct_existing");
});

test("5. Compte existant (OAuth) deja relie : pas de remplacement implicite", async () => {
  const h = onboardingHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_connection_type: "oauth",
      stripe_onboarding_status: "pending",
    },
  });

  const response = await h.post();

  assert.equal(response.status, 409);
  assert.equal((await response.json()).reason, "oauth_connected");
  assert.equal(h.calls.rpc.length, 0);
  assert.equal(h.stripe.create.length, 0);
});

test("6. Compte dedie demande : le compte inadapte est detache puis remplace", async () => {
  const h = onboardingHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_connection_type: "oauth",
      stripe_onboarding_status: "pending",
    },
  });

  const response = await h.post({ dedicated: true });

  assert.equal(response.status, 200);

  assert.equal(h.calls.rpc.length, 1);
  assert.equal(h.calls.rpc[0].name, "reset_club_stripe_connection");
  assert.equal(h.calls.rpc[0].args.p_club_id, CLUB_ID);
  assert.equal(h.calls.rpc[0].args.p_user_id, USER_ID);

  assert.equal(h.stripe.create.length, 1);
  assert.equal(h.club.stripe_account_id, "acct_newexpress");
});

test("7. Compte OAuth deja operationnel : jamais remplace", async () => {
  const h = onboardingHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_connection_type: "oauth",
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
    },
  });

  const response = await h.post({ dedicated: true });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).reason, "already_active");
  assert.equal(h.calls.rpc.length, 0);
  assert.equal(h.stripe.create.length, 0);
});

test("8. Argent deja en jeu : la base refuse, rien n'est cree", async () => {
  const h = onboardingHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_connection_type: "oauth",
    },
    dbOptions: {
      resetError: {
        code: "55000",
        message: "Ce club possede deja un historique financier.",
      },
    },
  });

  const response = await h.post({ dedicated: true });

  assert.equal(response.status, 409);
  assert.equal((await response.json()).reason, "financial_history");
  assert.equal(h.stripe.create.length, 0);
  // Le compte actuel n'a pas ete touche.
  assert.equal(h.club.stripe_account_id, ACCOUNT_ID);
});

test("9. Erreur Stripe : message generique, aucun detail interne", async () => {
  const h = onboardingHarness({
    stripeOptions: {
      createError: new Error("sk_live_secret rate_limit internal detail"),
    },
  });

  const response = await h.post();
  const body = JSON.stringify(await response.json());

  assert.equal(response.status, 500);
  assert.ok(!body.includes("sk_live"));
  assert.ok(!body.includes("internal detail"));
});

// ---------------------------------------------------------------------
// Route d'actualisation
// ---------------------------------------------------------------------

function refreshHarness({
  access = fullAccess(),
  club = {},
  stripeOptions = {},
} = {}) {
  const database = makeDb(club);
  const stripeSide = makeStripe(stripeOptions);

  const connect = loadModule("lib/stripe-connect.ts", {
    "@/lib/stripe": { stripe: stripeSide.stripe },
    "@/lib/supabase-admin": { supabaseAdmin: database.db },
  });

  const route = loadModule("app/api/admin/clubs/[id]/stripe-refresh/route.ts", {
    "next/server": nextServer,
    "@/lib/supabase-admin": { supabaseAdmin: database.db },
    "@/lib/stripe-connect": connect,
    "@/lib/admin-access": {
      getAdminAccess: async () => access,
      canManageClub: (a, id) => a.isManager || a.managedClubIds.includes(id),
    },
  });

  const post = () =>
    route.POST(new Request("https://www.k-re.org/x", { method: "POST" }), {
      params: Promise.resolve({ id: CLUB_ID }),
    });

  return { post, ...database, stripe: stripeSide.calls };
}

test("10. Actualisation : non authentifie ou non autorise = refus", async () => {
  assert.equal((await refreshHarness({ access: null }).post()).status, 401);

  const stranger = refreshHarness({
    access: fullAccess({ managedClubIds: [] }),
  });

  assert.equal((await stranger.post()).status, 403);
  assert.equal(stranger.stripe.retrieve.length, 0);
});

test("11. Actualisation : relit Stripe et met l'etat a jour", async () => {
  const h = refreshHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_connection_type: "oauth",
      stripe_oauth_connected_at: "2026-11-16T12:00:00Z",
      stripe_account_updated_at: new Date(Date.now() - 60_000).toISOString(),
    },
    stripeOptions: {
      retrieved: {
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        capabilities: { transfers: "active" },
        requirements: { currently_due: [], past_due: [], disabled_reason: null },
      },
    },
  });

  const response = await h.post();
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.connected, true);
  assert.equal(body.ready, true);
  assert.equal(body.level, "ready");
  assert.ok(h.stripe.retrieve.length >= 1);
});

test("12. Actualisation : pas d'abus (delai minimal entre deux appels)", async () => {
  const h = refreshHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_account_updated_at: new Date().toISOString(),
    },
  });

  const body = await (await h.post()).json();

  assert.equal(body.throttled, true);
  assert.equal(h.stripe.retrieve.length, 0);
});

test("13. Actualisation sans compte relie : aucune erreur, aucun appel Stripe", async () => {
  const h = refreshHarness();
  const body = await (await h.post()).json();

  assert.equal(body.connected, false);
  assert.equal(h.stripe.retrieve.length, 0);
});

test("14. Actualisation : erreur Stripe = message clair, jamais de detail interne", async () => {
  const h = refreshHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_account_updated_at: new Date(Date.now() - 60_000).toISOString(),
    },
    stripeOptions: { retrieveError: new Error("secret internal failure") },
  });

  const response = await h.post();
  const text = JSON.stringify(await response.json());

  assert.equal(response.status, 502);
  assert.ok(!text.includes("secret internal"));
  assert.match(text, /Réessayez/);
});

// ---------------------------------------------------------------------
// Publication d'une soirée sans Stripe
// ---------------------------------------------------------------------

function publishHarness({ club }) {
  const events = {
    id: EVENT_ID,
    club_id: CLUB_ID,
    status: "draft",
    name: "Soirée test",
  };

  const writes = [];

  const db = {
    from(table) {
      const query = {
        select() {
          return query;
        },
        eq() {
          return query;
        },
        update(data) {
          writes.push({ table, data });
          return query;
        },
        async maybeSingle() {
          return {
            data: table === "clubs" ? club : events,
            error: null,
          };
        },
        async single() {
          return { data: { ...events, status: "published" }, error: null };
        },
      };

      return query;
    },
  };

  const route = loadModule("app/api/admin/events/[id]/status/route.ts", {
    "next/server": nextServer,
    "@/lib/supabase-admin": { supabaseAdmin: db },
    "@/lib/admin-access": {
      getAdminAccess: async () => fullAccess(),
      canManageEvent: async () => true,
    },
  });

  const patch = (status = "published") =>
    route.PATCH(
      new Request("https://www.k-re.org/x", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id: EVENT_ID }) }
    );

  return { patch, writes };
}

test("15. Publier une soiree sans Stripe : AUTORISE, ventes signalees fermees", async () => {
  const h = publishHarness({
    club: {
      stripe_account_id: null,
      stripe_charges_enabled: false,
      stripe_payouts_enabled: false,
      commission_bps: 1500,
    },
  });

  const response = await h.patch();
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.salesOpen, false);
  assert.match(body.message, /s'ouvriront dès que votre compte Stripe sera activé/);
  assert.equal(h.writes.length, 1);
});

test("16. Publier avec un compte Stripe operationnel : ventes ouvertes", async () => {
  const h = publishHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
      commission_bps: 1500,
    },
  });

  const body = await (await h.patch()).json();

  assert.equal(body.salesOpen, true);
  assert.equal(body.message, "La soirée est maintenant publiée.");
});

test("17. Commission non configuree : ventes signalees fermees", async () => {
  const h = publishHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_charges_enabled: true,
      stripe_payouts_enabled: true,
      commission_bps: null,
    },
  });

  assert.equal((await (await h.patch()).json()).salesOpen, false);
});

test("18. Passer en brouillon ne depend jamais de Stripe", async () => {
  const h = publishHarness({
    club: { stripe_account_id: null, stripe_charges_enabled: false },
  });

  const response = await h.patch("draft");

  assert.equal(response.status, 200);
});

// ---------------------------------------------------------------------
// Fermeture de la creation de reservations a acompte
// ---------------------------------------------------------------------

test("19. Migration : le declencheur ferme les NOUVELLES reservations a acompte", () => {
  const sql = readFileSync(
    "supabase/migrations/20261123120000_flexible_stripe_connection.sql",
    "utf8"
  );

  assert.match(sql, /create (or replace )?trigger block_new_legacy_deposit_reservations/);
  assert.match(sql, /before insert on public\.reservations/i);
  assert.match(sql, /new\.payment_model = 'legacy_deposit'/);

  // Ne vise que l'insertion : jamais UPDATE ni DELETE.
  assert.ok(!/before (update|delete)/i.test(sql));
});

test("20. Migration : fonctions financieres reservees au serveur uniquement", () => {
  const sql = readFileSync(
    "supabase/migrations/20261123120000_flexible_stripe_connection.sql",
    "utf8"
  );

  for (const fn of [
    "link_club_stripe_oauth_account_v2",
    "reset_club_stripe_connection",
  ]) {
    assert.match(
      sql,
      new RegExp(`revoke all on function public\\.${fn}[\\s\\S]*?from public, anon, authenticated`)
    );
    assert.match(
      sql,
      new RegExp(`grant execute on function public\\.${fn}[\\s\\S]*?to service_role`)
    );
  }
});

test("21. Migration additive : aucune suppression de donnees ni de colonnes", () => {
  const sql = readFileSync(
    "supabase/migrations/20261123120000_flexible_stripe_connection.sql",
    "utf8"
  );

  assert.ok(!/\bdrop\s+(table|column|function|trigger|constraint|index|schema|view)\b/i.test(sql), "aucun DROP dans la migration");
  assert.ok(!/drop table/i.test(sql));
  assert.ok(!/drop column/i.test(sql));
  assert.ok(!/truncate/i.test(sql));
  assert.ok(!/delete from/i.test(sql));
  // L'ancienne fonction de rattachement est conservee.
  assert.ok(!/drop function[^;]*link_club_stripe_oauth_account\b(?!_v2)/i.test(sql));
});

test("22. Publication : meme regle que la base (paiements actifs suffisent a ouvrir les ventes)", async () => {
  const h = publishHarness({
    club: {
      stripe_account_id: ACCOUNT_ID,
      stripe_charges_enabled: true,
      stripe_payouts_enabled: false,
      commission_bps: 1500,
    },
  });

  // create_full_payment_reservation n'exige que les paiements actifs.
  assert.equal((await (await h.patch()).json()).salesOpen, true);
});

test("23. Pages client : plus aucune mention de Deposit ni de reste a payer sur place", () => {
  for (const file of [
    "app/booking/[id]/BookingClient.tsx",
    "app/checkout/[id]/CheckoutClient.tsx",
  ]) {
    const source = readFileSync(file, "utf8");

    assert.ok(!/Deposit/.test(source), `${file} mentionne encore le Deposit`);
    assert.ok(!/À payer sur/.test(source), `${file} mentionne encore un reste sur place`);
    assert.ok(!/remainingPerPerson|depositPerPerson/.test(source), file);
  }
});

test("24. Page de reservation : bouton ferme tant que les ventes ne sont pas ouvertes", () => {
  const source = readFileSync("app/booking/[id]/BookingClient.tsx", "utf8");

  assert.match(source, /salesOpen/);
  assert.match(source, /Réservations bientôt ouvertes/);
  // Le lien vers le paiement n'existe que si la reservation est possible.
  assert.match(source, /availableSpots > 0 &&\s*!deadlinePassed &&\s*salesOpen/);
});

test("25. Page de reservation : l'etat financier du club n'est jamais transmis au navigateur", () => {
  const page = readFileSync("app/booking/[id]/page.tsx", "utf8");
  const client = readFileSync("app/booking/[id]/BookingClient.tsx", "utf8");

  // Les commentaires de code ne sont pas envoyes comme donnees : on
  // verifie uniquement les identifiants reellement presents.
  const code = client
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "");

  assert.match(page, /isClubSalesOpen/);
  assert.ok(!/commission/i.test(code), "commission visible cote navigateur");
  assert.ok(!/stripe_/.test(code), "etat Stripe visible cote navigateur");
  assert.ok(!/club_net|service_fee_rate/i.test(code));
});

test("26. QR du pass : code seul, fond clair avec marge, scanner accepte ancien et nouveau format", () => {
  const confirmation = readFileSync("app/confirmation/[id]/ConfirmationClient.tsx", "utf8");
  const scanner = readFileSync("app/admin/scan/ScanClient.tsx", "utf8");

  // Marge claire obligatoire autour du QR (les lecteurs web echouent sur fond sombre).
  assert.ok(/bg-white p-/.test(confirmation), "le QR doit etre entoure d'une marge claire");
  assert.ok(!/bg-\[#111111\] p-5">\s*<QRCodeSVG/.test(confirmation), "ancien fond sombre autour du QR");
  // Charge utile courte : le code de reservation seul.
  assert.ok(/const qrValue =\s*reservationCode;/.test(confirmation), "le QR doit contenir le code seul");
  // Le scanner continue d'accepter l'ancien format JSON et le code seul.
  assert.ok(/vip-share-reservation/.test(scanner));
  assert.ok(/qrbox:\s*\(/.test(scanner), "zone de scan adaptative");
});

test("27. Pass et email : un paiement integral n'affiche ni Deposit ni reste sur place", () => {
  const confirmation = readFileSync("app/confirmation/[id]/ConfirmationClient.tsx", "utf8");
  const list = readFileSync("app/reservations/page.tsx", "utf8");
  const email = readFileSync("lib/email/reservation-confirmed.ts", "utf8");

  for (const [name, source] of [["confirmation", confirmation], ["liste", list], ["email", email]]) {
    assert.ok(!/Deposit/.test(source), `${name} mentionne encore Deposit`);
    assert.ok(/remainingAmount > 0|remaining_amount\) > 0/.test(source), `${name} : reste sur place non conditionnel`);
  }
});

test("28. Remboursement : le bouton manager appelle la route du paiement integral, avec confirmation ecrite", () => {
  const button = readFileSync("components/manager/ManagerRefundButton.tsx", "utf8");
  const page = readFileSync("app/manager/events/[id]/page.tsx", "utf8");

  assert.ok(/\/api\/manager\/reservations\/\$\{reservationId\}\/refund/.test(button));
  assert.ok(/REMBOURSER/.test(button), "confirmation ecrite obligatoire");
  assert.ok(/ManagerRefundButton/.test(page));
  // Le bouton n'est propose que pour une transaction confirmee.
  assert.ok(/transaction\.status ===\s*"confirmed" && \(\s*<ManagerRefundButton/.test(page));
});


test("29. Remboursement : le bouton annonce le prix VIP et precise que les frais de service ne sont pas rembourses", () => {
  const button = readFileSync("components/manager/ManagerRefundButton.tsx", "utf8");
  const page = readFileSync("app/manager/events/[id]/page.tsx", "utf8");
  const lib = readFileSync("lib/full-payment-refund.ts", "utf8");

  assert.ok(/ne sont pas rembours/.test(button));
  assert.ok(/amountLabel=\{`\$\{\(\s*transaction\.vip_subtotal_cents/.test(page), "le montant annonce doit etre le prix VIP");
  assert.ok(!/amount:\s*txn\.total_customer_cents/.test(lib), "le remboursement Stripe ne doit jamais etre le total");
  assert.ok(/refundableCents\(txn\)/.test(lib));
});

test("30. customer-facing amounts show the service fee and the real total paid", () => {
  const helper = readFileSync("lib/reservation-fees.ts", "utf8");
  assert.match(helper, /payment_transactions/);
  assert.match(helper, /\.eq\("status", "confirmed"\)/);

  for (const file of [
    "app/confirmation/[id]/page.tsx",
    "app/reservations/page.tsx",
    "lib/email/reservation-confirmed.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /getServiceFeesByReservation/, file);
  }

  const client = readFileSync("app/confirmation/[id]/ConfirmationClient.tsx", "utf8");
  assert.match(client, /Frais de service/);
  assert.match(client, /depositPaid \+ serviceFee/);
});

test("31. customers are told what happens when a table is not full, everywhere", () => {
  const copy = readFileSync("lib/table-not-full-copy.ts", "utf8");
  assert.match(copy, /pas pleine/);
  assert.match(copy, /fusion/i);
  assert.match(copy, /remboursé du prix de ta place/);

  for (const file of [
    "app/page.tsx",
    "lib/email/reservation-confirmed.ts",
    "components/TableNotFullNotice.tsx",
  ]) {
    assert.match(readFileSync(file, "utf8"), /table-not-full-copy/, file);
  }

  assert.match(readFileSync("app/events/[id]/page.tsx", "utf8"), /TableNotFullNotice variant="card"/);
  assert.match(readFileSync("app/checkout/[id]/CheckoutClient.tsx", "utf8"), /TableNotFullNotice variant="compact"/);
  assert.match(readFileSync("app/confirmation/[id]/ConfirmationClient.tsx", "utf8"), /TableNotFullNotice variant="next-steps"/);

  const terms = readFileSync("app/terms/page.tsx", "utf8");
  assert.match(terms, /id="table-non-complete"/);
  assert.match(terms, /frais de\s+service K-RÉ, affichés avant le paiement,\s+ne sont pas remboursés/);
});

test("32. legacy deposit leftovers are gone from customer and club-facing text", () => {
  const terms = readFileSync("app/terms/page.tsx", "utf8");
  assert.doesNotMatch(terms, /Deposit/);
  assert.match(terms, /intégralité\s+du prix de ses places/);

  const newForm = readFileSync("app/admin/events/new/NewEventForm.tsx", "utf8");
  assert.doesNotMatch(newForm, /Le Deposit/);
  assert.match(newForm, /La commission doit être comprise/);

  // The legacy deposit refund button must not be offered on full-payment
  // reservations: its route only handles legacy deposits.
  const adminPage = readFileSync("app/admin/events/[id]/page.tsx", "utf8");
  assert.match(adminPage, /hasRefundablePayment && !isFullPayment \? <AdminRefundButton/);
});

test("33. 'Rejoins ma table' link: shareable, public-data only, previewable", () => {
  const invite = readFileSync("lib/table-invite.ts", "utf8");
  assert.match(invite, /\/events\/\$\{encodeURIComponent\(eventSlug\)\}\?table=/);
  assert.doesNotMatch(invite, /firstname|email|user_id/i);

  const eventPage = readFileSync("app/events/[id]/page.tsx", "utf8");
  assert.match(eventPage, /generateMetadata/);
  assert.match(eventPage, /index: false/);
  assert.match(eventPage, /On t&apos;invite à rejoindre la table/);
  // The table id is only matched against loaded offers, never echoed raw.
  assert.doesNotMatch(eventPage, /\{invitedTableId\}/);

  const confirmation = readFileSync("app/confirmation/[id]/ConfirmationClient.tsx", "utf8");
  assert.match(confirmation, /<ShareTableButton/);

  const button = readFileSync("components/ShareTableButton.tsx", "utf8");
  assert.match(button, /navigator\.share/);
  assert.match(button, /wa\.me/);

  const email = readFileSync("lib/email/reservation-confirmed.ts", "utf8");
  assert.match(email, /Invite tes amis à ta table/);
});
