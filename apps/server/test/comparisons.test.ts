import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
let fake: FakeLlm | undefined;
afterEach(() => {
  app?.close();
  fake?.stop();
});
const decisionModel = (id: string) => ({
  id,
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
  supported_parameters: ["structured_outputs"],
});
const CATEGORIES = [
  { id: "important", name: "Important", description: "Urgent.", parentId: null, target: { kind: "stay" } },
  { id: "pro", name: "Pro", description: "Travail.", parentId: null },
  { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
  { id: "newsletters", name: "Newsletters", description: "Lettres.", parentId: null },
];
const eml = (subject: string, i: number, from: string) =>
  `From: ${from}\r\nSubject: ${subject}\r\nMessage-ID: <m${i}@x.fr>\r\nDate: Mon, 01 Dec 2026 10:00:00 +0000\r\n\r\nCorps ${subject}.\r\n`;

const calls = new Map<string, number>();
/** Le « bon » modèle range juste ; le « mauvais » met tout en Newsletters ; l'« instable » hésite. */
function reply(body: unknown): string {
  const b = body as {
    model: string;
    messages: { role: string; content: string }[];
    response_format: {
      json_schema: { schema: { properties: { scores: { properties: Record<string, unknown> } } } };
    };
  };
  const user = b.messages.find((m) => m.role === "user")?.content ?? "";
  // Une réponse conforme au schéma demandé : un score pour chaque Catégorie du Profil, rien de plus.
  const scores: Record<string, number> = Object.fromEntries(
    Object.keys(b.response_format.json_schema.schema.properties.scores.properties).map((id) => [id, 0]),
  );
  if (b.model === "bon-modele" && user.includes("Facture")) scores.pro_factures = 0.95;
  else scores.newsletters = 0.9;
  // Le bon modèle doute un peu sur les lettres (score moyen sur Factures) : utile pour calibrer les seuils.
  if (b.model === "bon-modele" && !user.includes("Facture")) scores.pro_factures = 0.5;
  // Modèle instable : pour un même email, ses réponses alternent d'une passe à l'autre (quel que soit
  // l'ordre d'arrivée des appels, les 3 passes d'un email ne sont jamais toutes identiques).
  if (b.model === "instable") {
    const n = (calls.get(user) ?? 0) + 1;
    calls.set(user, n);
    scores.newsletters = n % 2 ? 0.9 : 0;
    scores.important = n % 2 ? 0 : 0.9;
  }
  return JSON.stringify({ scores, justification: "Test." });
}

async function setup(n = 60) {
  fake = startFakeLlm({
    apiKey: "k",
    models: [decisionModel("bon-modele"), decisionModel("mauvais-modele"), decisionModel("instable")],
    reply,
    usageCost: 0.001,
  });
  app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "k",
  });
  // Le faux LLM est sur 127.0.0.1 (vu comme local : 1 appel à la fois, 60/min) : on relève les limites.
  await app.call("PATCH", `/api/providers/${provider.id}`, { limits: { perMinute: 10_000, concurrency: 8 } });
  const content = (model: string) => ({
    providerId: provider.id,
    model,
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: CATEGORIES,
  });
  const { json: good } = await app.call("POST", "/api/profiles", {
    name: "Bon",
    content: content("bon-modele"),
  });
  const { json: bad } = await app.call("POST", "/api/profiles", {
    name: "Mauvais",
    content: content("mauvais-modele"),
  });
  const { json: dataset } = await app.call("POST", "/api/datasets", { name: "Jeu", profileId: good.id });
  const form = new FormData();
  for (let i = 0; i < n; i++) {
    const facture = i % 2 === 0;
    form.append(
      "files",
      new File(
        [eml(facture ? `Facture ${i}` : `Lettre ${i}`, i, facture ? "factures@edf.fr" : "news@lemonde.fr")],
        `m${i}.eml`,
      ),
    );
  }
  await app.callForm(`/api/datasets/${dataset.id}/import/files`, form);
  const rows = (await app.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows as {
    id: number;
    subject: string;
  }[];
  for (const r of rows) {
    await app.call("PUT", `/api/datasets/${dataset.id}/emails/${r.id}`, {
      labels: r.subject.startsWith("Facture") ? ["pro_factures"] : ["newsletters"],
    });
  }
  return { a: app, good, bad, dataset, rows, provider, content };
}

async function runComparison(
  a: NonNullable<typeof app>,
  datasetId: number,
  profiles: { profileId: number; version?: number }[],
) {
  const started = await a.call("POST", `/api/datasets/${datasetId}/comparisons`, { profiles });
  expect(started.status).toBe(202);
  let c = started.json;
  for (let i = 0; i < 300 && c.status === "running"; i++) {
    await Bun.sleep(20);
    c = (await a.call("GET", `/api/comparisons/${c.id}`)).json;
  }
  return c;
}

describe("Comparaison de Profils", () => {
  test("verdict sur l'exactitude de l'Action, métriques complémentaires, coût et latence ; réponses en cache", async () => {
    const { a, good, bad, dataset } = await setup();
    const c = await runComparison(a, dataset.id, [{ profileId: good.id }, { profileId: bad.id }]);
    expect(c).toMatchObject({ status: "done", evaluated: 60, excludedPinned: 0 });
    const [g, b] = c.profiles;
    expect(g).toMatchObject({
      name: "Bon",
      version: 1,
      actionAccuracy: { value: 1 },
      exactMatch: { value: 1 },
      microF1: 1,
      failed: 0,
    });
    expect(b.actionAccuracy.value).toBeCloseTo(0.5, 10);
    expect(b.actionAccuracy.low).toBeGreaterThan(0.37);
    expect(b.hierarchical).toBeCloseTo(0.5, 10);
    expect(g.cost).toBeCloseTo(0.06, 10);
    expect(g.avgLatencyMs).toBeGreaterThanOrEqual(0);
    expect(c.verdict).toMatchObject({ kind: "winner", best: "Bon", warning: expect.stringContaining("100") });
    expect(b.categories.find((x: { id: string }) => x.id === "pro_factures")).toMatchObject({
      f1: 0,
      support: 30,
      absent: false,
    });
    // Matrice Action attendue × obtenue du mauvais Profil : les factures partent dans Newsletters.
    expect(b.matrix.cells).toContainEqual({
      expected: "Pro/Factures/edf.fr",
      obtained: "Newsletters/edf.fr",
      count: 30,
    });

    const before = fake?.requests.length ?? 0;
    const again = await runComparison(a, dataset.id, [{ profileId: good.id }, { profileId: bad.id }]);
    expect(again.status).toBe("done");
    expect(fake?.requests.length).toBe(before);
    expect((await a.call("GET", `/api/datasets/${dataset.id}/comparisons`)).json).toHaveLength(2);
  }, 60_000);

  test("Exemples épinglés exclus de l'évaluation ; aucun verdict sous 50 emails", async () => {
    const { a, good, bad, dataset, rows } = await setup(52);
    await a.call("POST", `/api/profiles/${good.id}/pins`, { datasetEmailId: rows[0]?.id });
    await a.call("POST", `/api/profiles/${good.id}/pins`, { datasetEmailId: rows[1]?.id });
    await a.call("POST", `/api/profiles/${good.id}/pins`, { datasetEmailId: rows[2]?.id });
    const c = await runComparison(a, dataset.id, [{ profileId: good.id }, { profileId: bad.id }]);
    expect(c).toMatchObject({ evaluated: 49, excludedPinned: 3 });
    expect(c.profiles[0]).toMatchObject({ version: 4 });
    expect(c.verdict).toMatchObject({ kind: "too-small" });
  }, 60_000);

  test("arbres de Catégories différents : comparaison sur l'Action, Catégories absentes signalées", async () => {
    const { a, good, dataset, content } = await setup();
    const reduced = { ...content("bon-modele"), categories: CATEGORIES.filter((c) => c.id !== "important") };
    const { json: other } = await a.call("POST", "/api/profiles", { name: "Réduit", content: reduced });
    const c = await runComparison(a, dataset.id, [{ profileId: good.id }, { profileId: other.id }]);
    expect(c.treeWarnings).toEqual(["« Réduit » n'a pas les Catégories : Important."]);
    expect(c.profiles[1].categories.find((x: { id: string }) => x.id === "important")).toMatchObject({
      absent: true,
    });
    expect(c.profiles[1].actionAccuracy.value).toBe(1);
  }, 60_000);

  test("seuils calibrés : précision / rappel par seuil, seuil proposé, « Appliquer » crée une Version", async () => {
    const { a, good, dataset } = await setup();
    const c = await runComparison(a, dataset.id, [{ profileId: good.id }]);
    const cal = (await a.call("GET", `/api/comparisons/${c.id}/calibration?profileId=${good.id}&version=1`))
      .json;
    const factures = cal.categories.find((x: { id: string }) => x.id === "pro_factures");
    expect(factures).toMatchObject({ name: "Factures", current: 0.6, proposed: 0.55, support: 30 });
    expect(factures.rows.find((r: { threshold: number }) => r.threshold === 0.5)).toMatchObject({
      precision: 0.5,
      recall: 1,
    });
    expect(factures.rows.find((r: { threshold: number }) => r.threshold === 0.55)).toMatchObject({
      precision: 1,
      recall: 1,
    });

    const applied = await a.call("POST", `/api/profiles/${good.id}/thresholds`, {
      thresholds: { pro_factures: 0.55 },
    });
    expect(applied.status).toBe(200);
    expect(applied.json.version.number).toBe(2);
    expect(
      applied.json.version.content.categories.find((x: { id: string }) => x.id === "pro_factures").threshold,
    ).toBe(0.55);
    expect(
      (await a.call("POST", `/api/profiles/${good.id}/thresholds`, { thresholds: { inconnue: 0.5 } })).status,
    ).toBe(400);
  }, 60_000);

  test("K = 3 passes : score moyen par email et taux de stabilité ; réponses en cache par passe", async () => {
    const { a, good, dataset, content } = await setup();
    const { json: shaky } = await a.call("POST", "/api/profiles", {
      name: "Instable",
      content: content("instable"),
    });
    const started = await a.call("POST", `/api/datasets/${dataset.id}/comparisons`, {
      profiles: [{ profileId: good.id }, { profileId: shaky.id }],
      passes: 3,
    });
    let c = started.json;
    for (let i = 0; i < 300 && c.status === "running"; i++) {
      await Bun.sleep(20);
      c = (await a.call("GET", `/api/comparisons/${c.id}`)).json;
    }
    expect(c).toMatchObject({ status: "done", passes: 3 });
    const [g, s] = c.profiles;
    expect(g).toMatchObject({ stability: 1, actionAccuracy: { value: 1 } });
    expect(s.stability).toBe(0);
    expect(s.actionAccuracy.value).toBeGreaterThan(0.2);
    expect(s.actionAccuracy.value).toBeLessThan(0.5);
  }, 60_000);
});
