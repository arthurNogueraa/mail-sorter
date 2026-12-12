import { afterEach, describe, expect, test } from "bun:test";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
let fake: FakeLlm | undefined;
afterEach(() => {
  app?.close();
  fake?.stop();
});

const API_KEY = "sk-or-v1-0123456789abcdefWXYZ";

describe("API des Fournisseurs", () => {
  test("crée un Fournisseur et ne renvoie jamais la clé, seulement sa forme masquée", async () => {
    app = await startSignedInApp();
    const created = await app.call("POST", "/api/providers", {
      name: "OpenRouter",
      kind: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: API_KEY,
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      name: "OpenRouter",
      kind: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: { status: "ok", masked: "••••WXYZ" },
    });
    expect(created.text).not.toContain(API_KEY);

    const listed = await app.call("GET", "/api/providers");
    expect(listed.json).toHaveLength(1);
    expect(listed.text).not.toContain(API_KEY);
  });

  test("modifie un Fournisseur, remplace sa clé sans jamais la relire, puis le supprime avec sa clé", async () => {
    app = await startSignedInApp();
    const { json: created } = await app.call("POST", "/api/providers", {
      name: "Ollama",
      kind: "openai-compatible",
      baseUrl: "http://localhost:11434/v1",
      apiKey: "ancienne-cle-AAAA",
    });
    const patched = await app.call("PATCH", `/api/providers/${created.id}`, {
      name: "Ollama du salon",
      apiKey: "nouvelle-cle-BBBB",
    });
    expect(patched.status).toBe(200);
    expect(patched.json).toMatchObject({ name: "Ollama du salon", apiKey: { masked: "••••BBBB" } });
    expect(patched.text).not.toContain("nouvelle-cle");

    expect((await app.call("DELETE", `/api/providers/${created.id}`)).status).toBe(204);
    expect((await app.call("GET", `/api/providers/${created.id}`)).status).toBe(404);
    expect((await app.call("GET", "/api/providers")).json).toEqual([]);
  });

  test("refuse un Fournisseur invalide (type inconnu, clé vide)", async () => {
    app = await startSignedInApp();
    const res = await app.call("POST", "/api/providers", { name: "X", kind: "gemini", apiKey: "" });
    expect(res.status).toBe(400);
  });

  test("« Tester » appelle le Fournisseur avec sa clé et rapporte le résultat", async () => {
    fake = startFakeLlm({ apiKey: API_KEY });
    app = await startSignedInApp();
    const { json: p } = await app.call("POST", "/api/providers", {
      name: "Local",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: API_KEY,
    });
    const res = await app.call("POST", `/api/providers/${p.id}/test`, { model: "llama3.1:8b" });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
  });

  test("ne propose que des modèles de décision ou « à tester », jamais d'embedding, d'audio ou d'image", async () => {
    fake = startFakeLlm({
      apiKey: API_KEY,
      models: [
        { id: "llama3.1:8b" },
        { id: "nomic-embed-text" },
        { id: "whisper-1" },
        {
          id: "openai/gpt-4.1-mini",
          architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          supported_parameters: ["structured_outputs"],
        },
        {
          id: "google/image-gen",
          architecture: { input_modalities: ["text"], output_modalities: ["image"] },
          supported_parameters: [],
        },
      ],
    });
    app = await startSignedInApp();
    const { json: p } = await app.call("POST", "/api/providers", {
      name: "Mixte",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: API_KEY,
    });
    const res = await app.call("GET", `/api/providers/${p.id}/models`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual([
      { id: "llama3.1:8b", verdict: "needs-test", selectable: false },
      { id: "openai/gpt-4.1-mini", verdict: "decision", selectable: true },
    ]);
  });

  test("un modèle « à tester » devient choisissable après un test de sortie structurée réussi", async () => {
    fake = startFakeLlm({
      apiKey: API_KEY,
      models: [{ id: "llama3.1:8b" }],
      reply: '{"categorie":"Factures","confiance":0.8}',
    });
    app = await startSignedInApp();
    const { json: p } = await app.call("POST", "/api/providers", {
      name: "Ollama",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: API_KEY,
    });
    const res = await app.call("POST", `/api/providers/${p.id}/models/validate`, { model: "llama3.1:8b" });
    expect(res.status).toBe(200);
    expect((await app.call("GET", `/api/providers/${p.id}/models`)).json).toEqual([
      { id: "llama3.1:8b", verdict: "needs-test", selectable: true },
    ]);
  });

  test("un modèle qui échoue au test de sortie structurée reste non choisissable", async () => {
    fake = startFakeLlm({
      apiKey: API_KEY,
      models: [{ id: "vieux-modele" }],
      reply: "Je pense que c'est une facture.",
    });
    app = await startSignedInApp();
    const { json: p } = await app.call("POST", "/api/providers", {
      name: "Vieux",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: API_KEY,
    });
    const res = await app.call("POST", `/api/providers/${p.id}/models/validate`, { model: "vieux-modele" });
    expect(res.status).toBe(422);
    expect(res.json.error).toContain("modèle de décision");
    expect((await app.call("GET", `/api/providers/${p.id}/models`)).json[0].selectable).toBe(false);
  });

  test("clé à ressaisir (clé maîtresse perdue) : message clair et code 409, jamais une erreur 500", async () => {
    app = await startSignedInApp();
    const { json: created } = await app.call("POST", "/api/providers", {
      name: "OpenRouter",
      kind: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: API_KEY,
    });
    app.db().run("UPDATE secrets SET needs_reentry = 1");
    const r = await app.call("GET", `/api/providers/${created.id}/models`);
    expect(r.status).toBe(409);
    expect(r.json.error).toContain("ressaisi");
  });
});
