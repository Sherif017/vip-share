import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import ts from "typescript";

/*
 * Tests du module PUR lib/stripe-account-status.ts.
 *
 * Ils figent deux choses distinctes :
 *   - la SOUPLESSE : ce qui n'empêche plus de relier un compte ;
 *   - la SÉCURITÉ : ce qui continue d'empêcher d'ouvrir les ventes et de
 *     verser de l'argent tant que Stripe n'a pas validé le compte.
 */

function loadStatusModule() {
  const source = ts.transpileModule(
    readFileSync("lib/stripe-account-status.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText;

  const loaded = { exports: {} };

  runInNewContext(
    source,
    { module: loaded, exports: loaded.exports },
    { filename: "lib/stripe-account-status.ts" }
  );

  return loaded.exports;
}

const status = loadStatusModule();

// Le module est évalué dans un contexte vm distinct : ses tableaux n'ont
// pas le même prototype que ceux du test. On compare donc des copies JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

const ID = "acct_1TestAccount";

function stripeAccount(overrides = {}) {
  return {
    id: ID,
    country: "FR",
    default_currency: "eur",
    charges_enabled: true,
    payouts_enabled: true,
    details_submitted: true,
    controller: { stripe_dashboard: { type: "full" } },
    capabilities: { transfers: "active" },
    requirements: {
      currently_due: [],
      past_due: [],
      eventually_due: [],
      pending_verification: [],
      disabled_reason: null,
      current_deadline: null,
      errors: [],
    },
    ...overrides,
  };
}

function snapshot(overrides = {}) {
  return status.snapshotFromStripeAccount(stripeAccount(overrides));
}

function requirements(overrides = {}) {
  return {
    ...stripeAccount().requirements,
    ...overrides,
  };
}

const CONNECTION = {
  accountId: ID,
  platformAccountId: "acct_platform",
  accountLivemode: false,
  serverMode: "test",
  scope: "read_write",
  snapshot: null,
};

// ---------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------

test("1. Normalisation d'un compte Stripe complet", () => {
  const s = snapshot();

  assert.equal(s.id, ID);
  assert.equal(s.country, "FR");
  assert.equal(s.chargesEnabled, true);
  assert.equal(s.dashboardType, "full");
  assert.equal(s.transfersStatus, "active");
  assert.deepEqual(s.requirements.currentlyDue, []);
});

test("2. Identifiant absent ou invalide : aucun instantané", () => {
  assert.equal(status.snapshotFromStripeAccount({}), null);
  assert.equal(status.snapshotFromStripeAccount({ id: "xyz" }), null);
  assert.equal(
    status.snapshotFromStripeAccount({ id: "acct_bad id" }),
    null
  );
});

test("3. Objet partiel : valeurs prudentes par défaut", () => {
  const s = status.snapshotFromStripeAccount({ id: ID });

  assert.equal(s.chargesEnabled, false);
  assert.equal(s.payoutsEnabled, false);
  assert.equal(s.detailsSubmitted, false);
  assert.equal(s.transfersStatus, null);
  assert.equal(s.country, null);
});

test("4. Relecture d'un instantané enregistré : aller-retour fidèle", () => {
  const original = snapshot({
    requirements: requirements({
      currently_due: ["external_account"],
      disabled_reason: "requirements.past_due",
      current_deadline: 1790000000,
    }),
  });

  const restored = status.parseStoredSnapshot(
    JSON.parse(JSON.stringify(original))
  );

  assert.deepEqual(restored, original);
});

test("5. Instantané enregistré corrompu : refusé sans supposition", () => {
  assert.equal(status.parseStoredSnapshot(null), null);
  assert.equal(status.parseStoredSnapshot("texte"), null);
  assert.equal(status.parseStoredSnapshot({ id: 12 }), null);
});

// ---------------------------------------------------------------------
// Pays
// ---------------------------------------------------------------------

test("6. Pays de versement : EEE, Royaume-Uni, Suisse", () => {
  for (const code of ["FR", "BE", "DE", "ES", "IT", "NL", "PT", "IE", "NO", "GB", "CH"]) {
    assert.equal(status.isSettlementCountry(code), true, code);
  }

  assert.equal(status.isSettlementCountry("fr"), true);
});

test("7. Pays hors zone : non pris en charge", () => {
  for (const code of ["US", "CA", "MA", "AE", "BR", "", null, undefined]) {
    assert.equal(status.isSettlementCountry(code), false, String(code));
  }
});

// ---------------------------------------------------------------------
// CONNEXION : ce qui est accepté
// ---------------------------------------------------------------------

test("8. Connexion : un compte tout juste créé, rien d'activé, est ACCEPTÉ", () => {
  const fresh = snapshot({
    charges_enabled: false,
    payouts_enabled: false,
    details_submitted: false,
    capabilities: { transfers: "inactive" },
    requirements: requirements({
      currently_due: ["external_account", "individual.verification.document"],
    }),
  });

  assert.equal(
    status.checkConnection({ ...CONNECTION, snapshot: fresh }),
    null
  );
});

test("9. Connexion : pays hors France, hors zone, type de compte : ACCEPTÉ", () => {
  for (const overrides of [
    { country: "BE" },
    { country: "US" },
    { controller: { stripe_dashboard: { type: "express" } } },
    { controller: { stripe_dashboard: { type: "none" } } },
    { capabilities: { transfers: "pending" } },
    { capabilities: {} },
  ]) {
    assert.equal(
      status.checkConnection({
        ...CONNECTION,
        snapshot: snapshot(overrides),
      }),
      null,
      JSON.stringify(overrides)
    );
  }
});

// ---------------------------------------------------------------------
// CONNEXION : ce qui reste refusé (sécurité)
// ---------------------------------------------------------------------

test("10. Connexion refusée : autorisation read_only", () => {
  const blocked = status.checkConnection({
    ...CONNECTION,
    scope: "read_only",
  });

  assert.equal(blocked.code, "scope_insufficient");
});

test("11. Connexion refusée : mélange TEST / LIVE", () => {
  for (const input of [
    { serverMode: "test", accountLivemode: true },
    { serverMode: "live", accountLivemode: false },
    { serverMode: null, accountLivemode: false },
    { serverMode: "test", accountLivemode: null },
  ]) {
    const blocked = status.checkConnection({ ...CONNECTION, ...input });

    assert.equal(blocked.code, "mode_mismatch", JSON.stringify(input));
    assert.equal(blocked.fix, "contact_support");
  }
});

test("12. Le message de mélange TEST/LIVE n'accuse pas l'organisateur", () => {
  const blocked = status.checkConnection({
    ...CONNECTION,
    serverMode: "test",
    accountLivemode: true,
  });

  assert.match(blocked.detail, /plateforme/i);
  assert.match(blocked.detail, /pas à cause de votre compte|et non à cause de votre compte/i);
});

test("13. Connexion refusée : le compte de K-RÉ lui-même", () => {
  const blocked = status.checkConnection({
    ...CONNECTION,
    platformAccountId: ID,
  });

  assert.equal(blocked.code, "platform_account");
  assert.equal(blocked.permanence, "permanent");
});

test("14. Connexion refusée : compte rejeté par Stripe", () => {
  for (const reason of ["rejected.fraud", "rejected.other", "rejected.terms_of_service"]) {
    const blocked = status.checkConnection({
      ...CONNECTION,
      snapshot: snapshot({
        requirements: requirements({ disabled_reason: reason }),
      }),
    });

    assert.equal(blocked.code, "rejected", reason);
    assert.equal(blocked.permanence, "permanent");
  }
});

// ---------------------------------------------------------------------
// ACTIVATION FINANCIÈRE : la sécurité n'est PAS assouplie
// ---------------------------------------------------------------------

test("15. OAuth : compte entièrement validé = prêt", () => {
  const a = status.assessAccount(snapshot(), { connectionType: "oauth" });

  assert.equal(a.financiallyReady, true);
  assert.equal(a.level, "ready");
  assert.equal(a.primaryFix, "none");
});

test("16. OAuth : chaque condition manquante empêche l'activation", () => {
  for (const overrides of [
    { charges_enabled: false },
    { payouts_enabled: false },
    { details_submitted: false },
    { capabilities: { transfers: "inactive" } },
    { capabilities: { transfers: "pending" } },
    { capabilities: {} },
  ]) {
    const a = status.assessAccount(snapshot(overrides), {
      connectionType: "oauth",
    });

    assert.equal(
      a.financiallyReady,
      false,
      JSON.stringify(overrides)
    );
  }
});

test("17. OAuth : le type de tableau de bord n'est plus exigé", () => {
  for (const type of ["full", "express", "none"]) {
    const a = status.assessAccount(
      snapshot({ controller: { stripe_dashboard: { type } } }),
      { connectionType: "oauth" }
    );

    assert.equal(a.financiallyReady, true, type);
  }
});

test("18. OAuth : un compte belge validé est prêt, un compte américain non", () => {
  assert.equal(
    status.assessAccount(snapshot({ country: "BE" }), {
      connectionType: "oauth",
    }).financiallyReady,
    true
  );

  const us = status.assessAccount(snapshot({ country: "US" }), {
    connectionType: "oauth",
  });

  assert.equal(us.financiallyReady, false);
  assert.equal(us.level, "incompatible");
  assert.equal(us.issues[0].code, "country_unsupported");
  assert.equal(us.issues[0].permanence, "permanent");
  assert.match(us.issues[0].detail, /États-Unis/);
});

test("19. Compte rejeté : jamais prêt, quel que soit le reste", () => {
  for (const connectionType of ["oauth", "express", null]) {
    const a = status.assessAccount(
      snapshot({
        requirements: requirements({ disabled_reason: "rejected.fraud" }),
      }),
      { connectionType }
    );

    assert.equal(a.financiallyReady, false, String(connectionType));
    assert.equal(a.level, "incompatible");
  }
});

test("20. Compte créé par K-RÉ (Express) : conditions historiques inchangées", () => {
  const ready = status.assessAccount(snapshot(), {
    connectionType: "express",
  });

  assert.equal(ready.financiallyReady, true);

  const noPayouts = status.assessAccount(
    snapshot({ payouts_enabled: false }),
    { connectionType: "express" }
  );

  assert.equal(noPayouts.financiallyReady, false);

  // Express : pays et capacité de transferts ne bloquent pas l'état ;
  // la capacité est revérifiée en direct avant tout transfert.
  const otherCountry = status.assessAccount(snapshot({ country: "US" }), {
    connectionType: "express",
  });

  assert.equal(otherCountry.financiallyReady, true);
});

// ---------------------------------------------------------------------
// DIAGNOSTIC : l'organisateur sait ce qui manque et quoi faire
// ---------------------------------------------------------------------

test("21. Vérification en cours : aucune action demandée", () => {
  const a = status.assessAccount(
    snapshot({
      charges_enabled: false,
      payouts_enabled: false,
      capabilities: { transfers: "pending" },
      requirements: requirements({
        pending_verification: ["individual.verification.document"],
      }),
    }),
    { connectionType: "oauth" }
  );

  assert.equal(a.level, "pending");
  assert.equal(a.primaryFix, "refresh");

  const issue = a.issues[0];

  assert.equal(issue.code, "verification_pending");
  assert.equal(issue.permanence, "temporary");
  assert.deepEqual(plain(issue.items), [
    "Pièce d'identité ou justificatif à fournir",
  ]);
  assert.match(issue.detail, /Aucune action/i);
});

test("22. Informations à fournir : liste lisible et dédoublonnée", () => {
  const a = status.assessAccount(
    snapshot({
      charges_enabled: false,
      payouts_enabled: false,
      details_submitted: false,
      capabilities: { transfers: "inactive" },
      requirements: requirements({
        currently_due: [
          "external_account",
          "individual.verification.document",
          "company.verification.document",
          "tos_acceptance.date",
          "tos_acceptance.ip",
        ],
      }),
    }),
    { connectionType: "oauth" }
  );

  assert.equal(a.level, "action_required");

  const issue = a.issues.find((i) => i.code === "information_required");

  assert.deepEqual(plain(issue.items), [
    "Compte bancaire (IBAN) pour recevoir vos versements",
    "Pièce d'identité ou justificatif à fournir",
    "Acceptation des conditions d'utilisation de Stripe",
  ]);
});

test("23. Le bouton proposé dépend du type de connexion", () => {
  const input = snapshot({
    charges_enabled: false,
    payouts_enabled: false,
    requirements: requirements({ currently_due: ["external_account"] }),
  });

  assert.equal(
    status.assessAccount(input, { connectionType: "oauth" }).primaryFix,
    "open_stripe"
  );

  assert.equal(
    status.assessAccount(input, { connectionType: "express" }).primaryFix,
    "continue_onboarding"
  );
});

test("24. Informations en retard : signalées comme telles", () => {
  const a = status.assessAccount(
    snapshot({
      payouts_enabled: false,
      requirements: requirements({
        currently_due: ["external_account"],
        past_due: ["external_account"],
        disabled_reason: "requirements.past_due",
      }),
    }),
    { connectionType: "express" }
  );

  assert.equal(a.issues[0].code, "information_overdue");
  assert.equal(a.level, "action_required");
});

test("25. Compte qui ne peut pas recevoir de versements : solution proposée", () => {
  const a = status.assessAccount(
    snapshot({ capabilities: { transfers: "inactive" } }),
    { connectionType: "oauth" }
  );

  const issue = a.issues.find((i) => i.code === "transfers_not_active");

  assert.equal(a.financiallyReady, false);
  assert.equal(a.level, "action_required");
  assert.equal(issue.fix, "create_dedicated_account");
  assert.match(issue.detail, /compte dédié/);
});

test("26. Activation des transferts en cours : simple attente", () => {
  const a = status.assessAccount(
    snapshot({ capabilities: { transfers: "pending" } }),
    { connectionType: "oauth" }
  );

  assert.equal(a.level, "pending");
  assert.equal(a.issues[0].code, "transfers_pending");
  assert.equal(a.primaryFix, "refresh");
});

test("27. Examen Stripe, pause : restrictions distinguées", () => {
  const review = status.assessAccount(
    snapshot({
      charges_enabled: false,
      requirements: requirements({ disabled_reason: "under_review" }),
    }),
    { connectionType: "oauth" }
  );

  assert.equal(review.level, "restricted");
  assert.equal(review.issues[0].permanence, "temporary");

  const paused = status.assessAccount(
    snapshot({
      charges_enabled: false,
      requirements: requirements({ disabled_reason: "platform_paused" }),
    }),
    { connectionType: "oauth" }
  );

  assert.equal(paused.primaryFix, "contact_support");
});

test("28. Rejet : incompatibilité définitive, autre compte proposé", () => {
  const a = status.assessAccount(
    snapshot({
      requirements: requirements({ disabled_reason: "rejected.fraud" }),
    }),
    { connectionType: "oauth" }
  );

  assert.equal(a.level, "incompatible");
  assert.equal(a.issues[0].permanence, "permanent");
  assert.equal(a.primaryFix, "switch_account");
});

test("29. Instantané absent : attente de synchronisation, jamais « prêt »", () => {
  const a = status.assessAccount(null, { connectionType: "oauth" });

  assert.equal(a.financiallyReady, false);
  assert.equal(a.level, "pending");
  assert.equal(a.issues[0].code, "awaiting_sync");
});

test("30. Compte non prêt sans explication précise : jamais un silence", () => {
  const a = status.assessAccount(
    snapshot({ charges_enabled: false }),
    { connectionType: "oauth" }
  );

  assert.equal(a.financiallyReady, false);
  assert.ok(a.issues.some((i) => i.severity === "blocking"));
  assert.ok(a.issues[0].detail.length > 20);
});

test("31. Devise différente de l'euro : simple remarque, ne bloque pas", () => {
  const a = status.assessAccount(
    snapshot({ default_currency: "sek", country: "SE" }),
    { connectionType: "oauth" }
  );

  assert.equal(a.financiallyReady, true);
  assert.equal(a.issues[0].code, "currency_note");
  assert.equal(a.issues[0].severity, "info");
});

test("32. Chaque problème bloquant propose une action", () => {
  const cases = [
    snapshot({ charges_enabled: false, details_submitted: false }),
    snapshot({ capabilities: { transfers: "inactive" } }),
    snapshot({ country: "US" }),
    snapshot({
      requirements: requirements({ pending_verification: ["company.tax_id"] }),
      charges_enabled: false,
    }),
  ];

  for (const input of cases) {
    const a = status.assessAccount(input, { connectionType: "oauth" });

    for (const item of a.issues.filter((i) => i.severity === "blocking")) {
      assert.notEqual(item.fix, "none", item.code);
      assert.ok(item.title.length > 0 && item.detail.length > 0);
    }
  }
});

test("33. Aucune donnée sensible dans les messages affichés", () => {
  const a = status.assessAccount(
    snapshot({
      charges_enabled: false,
      requirements: requirements({
        currently_due: ["external_account", "person_abc123.id_number"],
      }),
    }),
    { connectionType: "oauth" }
  );

  const text = JSON.stringify(a);

  assert.ok(!text.includes("acct_"), "pas d'identifiant de compte");
  assert.ok(!text.includes("person_abc123"), "pas d'identifiant de personne");
  assert.ok(!/sk_(live|test)_|whsec_/.test(text));
});

test("34. Libellés des informations demandées", () => {
  const cases = {
    external_account: /bancaire/i,
    "tos_acceptance.date": /conditions/i,
    "individual.first_name": /représentant/i,
    "company.address.line1": /entreprise/i,
    "company.tax_id": /SIREN|identification/i,
    "business_profile.url": /activité/i,
    "person_xyz.dob.day": /dirigeant|bénéficiaire/i,
    "individual.verification.document": /identité|justificatif/i,
    "quelque.chose.d.inconnu": /complémentaires/i,
  };

  for (const [path, expected] of Object.entries(cases)) {
    assert.match(status.describeRequirement(path), expected, path);
  }
});

// ---------------------------------------------------------------------
// Définition unique des « ventes ouvertes »
// ---------------------------------------------------------------------

test("35. Ventes ouvertes : compte relie + paiements actifs + commission configuree", () => {
  const open = {
    stripe_account_id: ID,
    stripe_charges_enabled: true,
    commission_bps: 1500,
  };

  assert.equal(status.isClubSalesOpen(open), true);
  // Une commission de 0 % est une commission configuree.
  assert.equal(status.isClubSalesOpen({ ...open, commission_bps: 0 }), true);
});

test("36. Ventes fermees : il suffit qu'une seule condition manque", () => {
  const open = {
    stripe_account_id: ID,
    stripe_charges_enabled: true,
    commission_bps: 1500,
  };

  for (const missing of [
    { stripe_account_id: null },
    { stripe_account_id: "" },
    { stripe_charges_enabled: false },
    { stripe_charges_enabled: null },
    { commission_bps: null },
    { commission_bps: undefined },
  ]) {
    assert.equal(
      status.isClubSalesOpen({ ...open, ...missing }),
      false,
      JSON.stringify(missing)
    );
  }

  assert.equal(status.isClubSalesOpen(null), false);
  assert.equal(status.isClubSalesOpen(undefined), false);
});

test("37. Compte Express jamais synchronise : on propose de reprendre l'inscription", () => {
  const a = status.assessAccount(null, { connectionType: null });

  assert.equal(a.financiallyReady, false);
  assert.equal(a.level, "action_required");
  assert.equal(a.primaryFix, "continue_onboarding");
  assert.match(a.issues[0].detail, /conservées/);

  // Un compte OAuth jamais relu attend simplement la synchronisation.
  const oauth = status.assessAccount(null, { connectionType: "oauth" });

  assert.equal(oauth.level, "pending");
  assert.equal(oauth.primaryFix, "refresh");
});
