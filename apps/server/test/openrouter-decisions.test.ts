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

async function setup() {
  fake = startFakeLlm({
    apiKey: "k",
    models: [
      { id: "typesafe/jev-1.14", name: "Jev 1.14" },
      { id: "liquid/d1.2", name: "d1.2" },
      { id: "perplexity/pplx-decider-v1.3", name: "Decider V1.3" },
    ],
    benchmarks: [
      { model: "liquid/d1.2", decision_index: 81 },
      { model: "typesafe/jev-1.14", decision_index: 74 },
    ],
    usageCost: 0.00002,
    // c1 = Pro, c2 = Pro > Factures.
    decisions: () => ({ c1: { noul: 0.7, confidence: 0.8 }, c2: { noul: 0.95, confidence: 0.9 } }),
  });
  app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OpenRouter",
    kind: "openrouter-decisions",
    baseUrl: fake.url,
    apiKey: "k",
  });
  return { app, provider };
}

describe("OpenRouter : modèles de décision (API Decisions)", () => {
  test("catalogue « decisions », trié par indice de qualité puis ordre du catalogue, tous choisissables", async () => {
    const { app, provider } = await setup();
    const res = await app.call("GET", `/api/providers/${provider.id}/models`);
    expect(res.status).toBe(200);
    expect(res.json.map((m: { id: string }) => m.id)).toEqual([
      "liquid/d1.2",
      "typesafe/jev-1.14",
      "perplexity/pplx-decider-v1.3",
    ]);
    expect(res.json[0]).toMatchObject({ selectable: true, qualityIndex: 81, recommended: true });
    expect(res.json[2]).toMatchObject({ selectable: true, qualityIndex: null });
    expect(fake?.requests.find((r) => r.path.endsWith("/models"))?.path).toBe("/api/v1/models");
  });

  test("une question oui/non par Catégorie ; les probabilités deviennent les scores, l'explication est rédigée", async () => {
    const { app, provider } = await setup();
    const content = {
      providerId: provider.id,
      model: "liquid/d1.2",
      fallback: null,
      temperature: null,
      input: DEFAULT_INPUT_SETTINGS,
      instructions: "",
      masking: false,
      threshold: 0.6,
      strategy: DEFAULT_STRATEGY,
      categories: [
        { id: "pro", name: "Pro", description: "Travail.", parentId: null },
        { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      ],
    };
    const email = {
      from: { name: "EDF", address: "factures@edf.fr" },
      subject: "Votre facture",
      date: "2026-12-10T08:30:00Z",
      text: "Montant : 84,20 €.",
    };
    const res = await app.call("POST", "/api/profiles/try", { content, email });
    expect(res.json).toMatchObject({
      ok: true,
      scores: { pro: 0.7, pro_factures: 0.95 },
      retained: [{ id: "pro_factures", path: "Pro > Factures" }],
      justification: "Pro > Factures à 95 % (seuil 60 %).",
    });
    const sent = fake?.requests.find((r) => r.path === "/api/alpha/decisions");
    expect(sent?.bearer).toBe("Bearer k");
    expect(sent?.body).toMatchObject({
      model: "liquid/d1.2",
      state: { email: expect.stringContaining("Votre facture") },
      questions: { c1: { type: "noul" }, c2: { type: "noul" } },
    });
  });
});
