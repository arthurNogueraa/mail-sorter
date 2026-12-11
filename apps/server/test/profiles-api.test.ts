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

const MODELS = [
  {
    id: "openai/gpt-4.1-mini",
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    supported_parameters: ["structured_outputs"],
  },
  { id: "llama3.1:8b" },
  { id: "nomic-embed-text" },
];

async function setup() {
  fake = startFakeLlm({ apiKey: "k", models: MODELS, reply: '{"categorie":"x","confiance":0.9}' });
  app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OpenRouter",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "k",
  });
  const content = (model = "openai/gpt-4.1-mini", fallback: string | null = null) => ({
    providerId: provider.id,
    model,
    fallback: fallback ? { providerId: provider.id, model: fallback } : null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: [
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
    ],
  });
  return { app, provider, content };
}

describe("API des Profils de décision", () => {
  test("créer un Profil crée sa Version 1", async () => {
    const { app, content } = await setup();
    const res = await app.call("POST", "/api/profiles", { name: "Perso", content: content() });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ name: "Perso", version: { number: 1, content: content() } });
  });

  test("refuse un contenu invalide avec la liste des problèmes", async () => {
    const { app, content } = await setup();
    const bad = {
      ...content(),
      categories: [{ id: "Pro Factures", name: "x", description: "", parentId: null }],
    };
    const res = await app.call("POST", "/api/profiles", { name: "Perso", content: bad });
    expect(res.status).toBe(400);
    expect(res.json.errors.join(" ")).toContain("Identifiant de Catégorie invalide");
  });

  test("refuse un modèle non choisissable (exclu, ou « à tester » non validé), y compris en repli", async () => {
    const { app, provider, content } = await setup();
    const embed = await app.call("POST", "/api/profiles", {
      name: "A",
      content: content("nomic-embed-text"),
    });
    expect(embed.status).toBe(422);
    expect(embed.json.error).toContain("modèle de décision");

    const untested = await app.call("POST", "/api/profiles", {
      name: "B",
      content: content("openai/gpt-4.1-mini", "llama3.1:8b"),
    });
    expect(untested.status).toBe(422);

    await app.call("POST", `/api/providers/${provider.id}/models/validate`, { model: "llama3.1:8b" });
    const ok = await app.call("POST", "/api/profiles", {
      name: "C",
      content: content("openai/gpt-4.1-mini", "llama3.1:8b"),
    });
    expect(ok.status).toBe(201);
  });

  test("modifier crée une nouvelle Version immuable ; un contenu identique n'en crée pas ; restaurer recrée l'ancienne", async () => {
    const { app, content } = await setup();
    const { json: p } = await app.call("POST", "/api/profiles", { name: "Perso", content: content() });

    const v2content = { ...content(), threshold: 0.75, instructions: "Sois strict." };
    const v2 = await app.call("PUT", `/api/profiles/${p.id}`, { name: "Perso", content: v2content });
    expect(v2.status).toBe(200);
    expect(v2.json.version).toMatchObject({ number: 2, content: v2content });

    const same = await app.call("PUT", `/api/profiles/${p.id}`, { name: "Perso", content: v2content });
    expect(same.json.version.number).toBe(2);

    const versions = await app.call("GET", `/api/profiles/${p.id}/versions`);
    expect(versions.json.map((v: { number: number }) => v.number)).toEqual([2, 1]);
    expect(versions.json[1].content).toEqual(content());

    const restored = await app.call("POST", `/api/profiles/${p.id}/versions/1/restore`);
    expect(restored.json.version).toMatchObject({ number: 3, content: content() });
    expect((await app.call("GET", `/api/profiles`)).json).toMatchObject([
      { id: p.id, name: "Perso", version: { number: 3 } },
    ]);
  });

  test("un contenu mal formé (sans Catégories, réglages d'entrée absents) est refusé en 400, sans plantage", async () => {
    const { app, content } = await setup();
    const { categories: _c, input: _i, ...broken } = content();
    const res = await app.call("POST", "/api/profiles", { name: "X", content: broken });
    expect(res.status).toBe(400);
    expect(res.json.errors.length).toBeGreaterThan(0);
  });
});
