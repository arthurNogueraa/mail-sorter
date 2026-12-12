import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

const NOW = "2026-12-11T10:00:00.000Z";

/** Prépare 2 Boîtes, un Profil et des décisions variées (données de test insérées directement). */
async function seeded() {
  const a = await startSignedInApp();
  app = a;
  const db = a.db();
  db.run("INSERT INTO providers (id, name, kind, created_at) VALUES (1, 'OR', 'anthropic', 'x')");
  db.run("INSERT INTO profiles (id, name, created_at) VALUES (1, 'Perso', 'x')");
  const content = {
    providerId: 1,
    model: "claude-haiku-5-5",
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "Les emails EDF sont des factures.",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: [
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      { id: "newsletters", name: "Newsletters", description: "Lettres.", parentId: null },
    ],
  };
  db.run("INSERT INTO profile_versions (profile_id, number, content, created_at) VALUES (1, 1, ?, 'x')", [
    JSON.stringify(content),
  ]);
  for (const [id, name] of [
    [1, "Perso"],
    [2, "Pro"],
  ] as const) {
    db.run(
      `INSERT INTO mailboxes (id, name, host, port, security, username, created_at, profile_id, active, simulation, mode)
       VALUES (?, ?, 'h', 993, 'tls', 'u', 'x', 1, 1, ?, ?)`,
      [id, name, id === 1 ? 0 : 1, id === 1 ? "auto" : "simulation"],
    );
  }
  const insert = (d: {
    mailbox: number;
    subject: string;
    from: string;
    status: string;
    retained?: { id: string; path: string }[];
    action?: unknown;
    created?: string;
    error?: string;
  }) =>
    db.run(
      `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
         status, retained, scores, justification, action, model, error, duration_ms, created_at, prompt)
       VALUES (?, 'INBOX', 1, ?, ?, ?, ?, 1, 1, ?, ?, ?, 'Justification.', ?, 'claude-haiku-5-5', ?, 840, ?, ?)`,
      [
        d.mailbox,
        `mid:${d.subject}`,
        d.subject,
        d.from,
        d.created ?? NOW,
        d.status,
        JSON.stringify(d.retained ?? []),
        JSON.stringify({ pro: 0.7, pro_factures: 0.92, newsletters: 0.03 }),
        d.action === undefined ? null : JSON.stringify(d.action),
        d.error ?? null,
        d.created ?? NOW,
        `Email à classer :\n\nSujet : ${d.subject}`,
      ],
    );
  const factures = [{ id: "pro_factures", path: "Pro > Factures" }];
  insert({
    mailbox: 1,
    subject: "Facture EDF",
    from: "EDF <factures@edf.fr>",
    status: "applied",
    retained: factures,
    action: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
  });
  insert({
    mailbox: 1,
    subject: "La matinale",
    from: "Le Monde <news@lemonde.fr>",
    status: "applied",
    retained: [{ id: "newsletters", path: "Newsletters" }],
    action: { kind: "move", folder: ["Newsletters", "lemonde.fr"] },
  });
  insert({
    mailbox: 1,
    subject: "Réunion",
    from: "Paul <paul@acme.io>",
    status: "kept",
    action: { kind: "stay", reason: "uncertain" },
  });
  insert({
    mailbox: 2,
    subject: "Facture OVH",
    from: "OVH <facture@ovh.com>",
    status: "simulated",
    retained: factures,
    action: { kind: "move", folder: ["Pro", "Factures", "ovh.com"] },
  });
  insert({
    mailbox: 2,
    subject: "Erreur",
    from: "x@y.fr",
    status: "failed",
    error: "Réponse du modèle non conforme au schéma de décision.",
  });
  insert({
    mailbox: 1,
    subject: "Vieille facture",
    from: "EDF <factures@edf.fr>",
    status: "applied",
    retained: factures,
    action: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
    created: "2026-11-02T09:00:00.000Z",
  });
  return a;
}

const subjects = (res: { json: { subject: string }[] }) => res.json.map((d) => d.subject).sort();

describe("journal des décisions", () => {
  test("filtres : Boîte, Catégorie, Action, statut, période, expéditeur ou sujet", async () => {
    const a = await seeded();
    expect(subjects(await a.call("GET", "/api/decisions?mailboxId=2"))).toEqual(["Erreur", "Facture OVH"]);
    expect(subjects(await a.call("GET", "/api/decisions?category=pro_factures"))).toEqual([
      "Facture EDF",
      "Facture OVH",
      "Vieille facture",
    ]);
    expect(subjects(await a.call("GET", "/api/decisions?action=stay"))).toEqual(["Réunion"]);
    expect(subjects(await a.call("GET", "/api/decisions?action=Newsletters"))).toEqual(["La matinale"]);
    expect(subjects(await a.call("GET", "/api/decisions?status=failed"))).toEqual(["Erreur"]);
    expect(subjects(await a.call("GET", "/api/decisions?from=2026-12-01&to=2026-12-31"))).not.toContain(
      "Vieille facture",
    );
    expect(subjects(await a.call("GET", "/api/decisions?q=edf"))).toEqual(["Facture EDF", "Vieille facture"]);
    expect(subjects(await a.call("GET", "/api/decisions?q=matinale"))).toEqual(["La matinale"]);
    const all = await a.call("GET", "/api/decisions");
    expect(all.json[0]).toMatchObject({ mailbox: { id: expect.any(Number), name: expect.any(String) } });
  });

  test("vues de l'Activité : à vérifier (incertain), rangés, laissés en vue (Catégorie qui reste en place)", async () => {
    const a = await seeded();
    a.db().run(
      `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
         status, retained, scores, justification, action, model, duration_ms, created_at)
       VALUES (1, 'INBOX', 9, 'mid:urgent', 'Urgent', 'Client <c@x.fr>', ?, 1, 1, 'kept', '[]', '{}', '', ?, 'm', 1, ?)`,
      [NOW, JSON.stringify({ kind: "stay", reason: "category" }), NOW],
    );
    expect(subjects(await a.call("GET", "/api/decisions?view=review"))).toEqual(["Réunion"]);
    expect(subjects(await a.call("GET", "/api/decisions?view=sorted"))).toEqual([
      "Facture EDF",
      "Facture OVH",
      "La matinale",
      "Vieille facture",
    ]);
    expect(subjects(await a.call("GET", "/api/decisions?view=kept"))).toEqual(["Urgent"]);
  });

  test("détail : noms des Catégories de la Version utilisée, pour lire les scores", async () => {
    const a = await seeded();
    const [edf] = (await a.call("GET", "/api/decisions?q=Facture%20EDF")).json;
    const detail = await a.call("GET", `/api/decisions/${edf.id}`);
    expect(detail.json.categoryPaths).toEqual({
      pro: "Pro",
      pro_factures: "Pro > Factures",
      newsletters: "Newsletters",
    });
  });

  test("détail : scores, justification, Version de Profil, prompt système et message envoyé, durée", async () => {
    const a = await seeded();
    const [edf] = (await a.call("GET", "/api/decisions?q=Facture%20EDF")).json;
    const detail = await a.call("GET", `/api/decisions/${edf.id}`);
    expect(detail.status).toBe(200);
    expect(detail.json).toMatchObject({
      subject: "Facture EDF",
      justification: "Justification.",
      profileVersion: 1,
      durationMs: 840,
      scores: { pro_factures: 0.92 },
      prompt: { user: "Email à classer :\n\nSujet : Facture EDF" },
    });
    expect(detail.json.prompt.system).toContain("Les emails EDF sont des factures.");
    expect((await a.call("GET", "/api/decisions/9999")).status).toBe(404);
  });
});

describe("tableau de bord", () => {
  test("une carte par Boîte, compteurs du jour, dernières décisions", async () => {
    const a = await seeded();
    const res = await a.call("GET", "/api/dashboard");
    expect(res.status).toBe(200);
    expect(res.json.mailboxes.map((m: { name: string; mode: string }) => [m.name, m.mode])).toEqual([
      ["Perso", "auto"],
      ["Pro", "simulation"],
    ]);
    expect(res.json.mailboxes[0]).toMatchObject({
      profile: { name: "Perso" },
      nextRunAt: expect.any(String),
    });
    expect(res.json.mailboxes[1].alerts).toContain("1 décision en échec aujourd'hui");
    expect(res.json.today).toEqual({ sorted: 2, keptInPlace: 1, simulated: 1, failed: 1 });
    expect(res.json.latest).toHaveLength(5);
    expect(res.json.latest.map((d: { subject: string }) => d.subject)).not.toContain("Vieille facture");
  });

  test("emails du jour par Catégorie (rangés ou simulés), la plus fournie d'abord", async () => {
    const a = await seeded();
    const res = await a.call("GET", "/api/dashboard");
    expect(res.json.categoriesToday).toEqual([
      { path: "Pro > Factures", count: 2 },
      { path: "Newsletters", count: 1 },
    ]);
  });
});
