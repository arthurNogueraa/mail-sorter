import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { startSignedInApp } from "./support/test-app";

let app: Awaited<ReturnType<typeof startSignedInApp>> | undefined;
afterEach(() => app?.close());

// Horloge des tests : 2026-12-11T10:00:00Z.
const RECENT = "2026-12-10T09:00:00.000Z";
const OLD = "2026-10-01T09:00:00.000Z";

const FACTURES = { id: "pro_factures", path: "Pro > Factures" };
const NEWSLETTERS = { id: "newsletters", path: "Newsletters" };

async function seeded() {
  const a = await startSignedInApp();
  app = a;
  const db = a.db();
  db.run("INSERT INTO providers (id, name, kind, created_at) VALUES (1, 'OR', 'anthropic', 'x')");
  db.run("INSERT INTO profiles (id, name, created_at) VALUES (1, 'Perso', 'x'), (2, 'Jamais utilisé', 'x')");
  const content = {
    providerId: 1,
    model: "claude-haiku-5-5",
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: [
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      { id: "newsletters", name: "Newsletters", description: "Lettres.", parentId: null },
    ],
    pinnedExamples: [{ subject: "Lettre", from: "x@y.fr", categoryIds: ["newsletters"] }],
  };
  for (const id of [1, 2])
    db.run("INSERT INTO profile_versions (profile_id, number, content, created_at) VALUES (?, 1, ?, 'x')", [
      id,
      JSON.stringify(content),
    ]);
  db.run(
    `INSERT INTO mailboxes (id, name, host, port, security, username, created_at, profile_id, active, simulation, mode)
     VALUES (1, 'Perso', 'h', 993, 'tls', 'u', 'x', 1, 1, 0, 'auto')`,
  );
  let n = 0;
  const insert = (d: {
    status: string;
    retained?: { id: string; path: string }[];
    action?: unknown;
    created?: string;
    previous?: { id: string; path: string }[];
  }) => {
    n++;
    db.run(
      `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
         status, retained, scores, justification, action, duration_ms, created_at, corrected_at, correction_previous)
       VALUES (1, 'INBOX', ?, ?, ?, 'a@b.fr', ?, 1, 1, ?, ?, '{}', '', ?, 10, ?, ?, ?)`,
      [
        n,
        `mid:${n}`,
        `Email ${n}`,
        d.created ?? RECENT,
        d.status,
        JSON.stringify(d.retained ?? []),
        d.action === undefined ? null : JSON.stringify(d.action),
        d.created ?? RECENT,
        d.previous ? RECENT : null,
        d.previous ? JSON.stringify({ status: "applied", retained: JSON.stringify(d.previous) }) : null,
      ],
    );
  };
  return { a, insert };
}

describe("Pistes d'amélioration", () => {
  test("rien n'a été trié : aucun Profil à améliorer", async () => {
    const { a } = await seeded();
    const r = await a.call("GET", "/api/improvement");
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ days: 30, profiles: [] });
  });

  test("compte les signaux d'erreur sur 30 jours et nomme les Catégories les plus corrigées", async () => {
    const { a, insert } = await seeded();
    const moved = { kind: "move" };
    for (let i = 0; i < 4; i++) insert({ status: "applied", retained: [FACTURES], action: moved });
    // 3 corrections Factures → Newsletters, 1 vers « laisser en place ».
    for (let i = 0; i < 3; i++)
      insert({ status: "applied", retained: [NEWSLETTERS], action: moved, previous: [FACTURES] });
    insert({
      status: "kept",
      retained: [],
      action: { kind: "stay", reason: "category" },
      previous: [FACTURES],
    });
    insert({ status: "undone", retained: [FACTURES], action: moved });
    insert({ status: "kept", action: { kind: "stay", reason: "uncertain" } });
    insert({ status: "failed" }); // une panne n'est pas une erreur de tri
    insert({ status: "applied", retained: [FACTURES], action: moved, previous: [NEWSLETTERS], created: OLD });

    const r = await a.call("GET", "/api/improvement");
    expect(r.status).toBe(200);
    expect(r.json.profiles).toHaveLength(1);
    const p = r.json.profiles[0];
    expect(p).toMatchObject({
      profileId: 1,
      name: "Perso",
      sorted: 10,
      corrected: 4,
      undone: 1,
      uncertain: 1,
      errorRate: 0.5,
      pinnedExamples: 1,
      threshold: 0.6,
    });
    expect(p.topCorrections).toEqual([
      { from: "Pro > Factures", to: "Newsletters", count: 3 },
      { from: "Pro > Factures", to: null, count: 1 },
    ]);
    expect(p.tips.map((t: { kind: string }) => t.kind)).toContain("confusion");
    expect(p.tips.find((t: { kind: string }) => t.kind === "confusion").text).toContain("Newsletters");
  });

  test("beaucoup d'emails laissés « À vérifier » : conseille de revoir le seuil", async () => {
    const { a, insert } = await seeded();
    for (let i = 0; i < 6; i++) insert({ status: "applied", retained: [FACTURES], action: { kind: "move" } });
    for (let i = 0; i < 4; i++) insert({ status: "kept", action: { kind: "stay", reason: "uncertain" } });
    const p = (await a.call("GET", "/api/improvement")).json.profiles[0];
    expect(p.uncertain).toBe(4);
    expect(p.tips.map((t: { kind: string }) => t.kind)).toContain("uncertain");
  });
});

describe("Affichage de la rubrique Amélioration", () => {
  test("visible par défaut, se masque et se réaffiche depuis les Réglages généraux", async () => {
    const { a } = await seeded();
    expect((await a.call("GET", "/api/settings/general")).json.showImprovement).toBe(true);
    const off = await a.call("PUT", "/api/settings/general", { showImprovement: false });
    expect(off.json.showImprovement).toBe(false);
    expect((await a.call("GET", "/api/settings/general")).json.showImprovement).toBe(false);
    expect((await a.call("PUT", "/api/settings/general", { showImprovement: "oui" })).status).toBe(400);
  });
});
