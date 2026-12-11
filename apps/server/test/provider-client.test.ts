import { afterEach, describe, expect, test } from "bun:test";
import { createProviderClient } from "../src/providers/provider-client";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";

let fake: FakeLlm | undefined;
afterEach(() => fake?.stop());

describe("adaptateur OpenAI-compatible", () => {
  test("liste les modèles, en gardant les capacités quand le serveur les décrit (format OpenRouter)", async () => {
    fake = startFakeLlm({
      models: [
        { id: "llama3.1:8b", object: "model" },
        {
          id: "openai/gpt-4.1-mini",
          architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          supported_parameters: ["structured_outputs"],
        },
      ],
    });
    const client = createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    expect(await client.listModels()).toEqual([
      { source: "openai-compatible", id: "llama3.1:8b" },
      {
        source: "openrouter",
        id: "openai/gpt-4.1-mini",
        inputModalities: ["text"],
        outputModalities: ["text"],
        supportedParameters: ["structured_outputs"],
      },
    ]);
  });
});

describe("adaptateur Anthropic", () => {
  test("liste les modèles avec le SDK officiel en transmettant la clé", async () => {
    fake = startFakeLlm({
      apiKey: "sk-ant-test",
      models: [
        {
          type: "model",
          id: "claude-haiku-5-5",
          display_name: "Claude Haiku 5.5",
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
    });
    const client = createProviderClient({ kind: "anthropic", baseUrl: fake.url, apiKey: "sk-ant-test" });
    expect(await client.listModels()).toEqual([{ source: "anthropic", id: "claude-haiku-5-5" }]);
    const sent = fake.requests.at(-1);
    expect([sent?.xApiKey, sent?.bearer]).toContainEqual(expect.stringContaining("sk-ant-test"));
  });
});

describe("test de connexion d'un Fournisseur", () => {
  test.each(["openai-compatible", "anthropic"] as const)(
    "%s : un appel minimal réussi rapporte la latence",
    async (kind) => {
      fake = startFakeLlm({ apiKey: "k" });
      const baseUrl = kind === "anthropic" ? fake.url : `${fake.url}/v1`;
      const result = await createProviderClient({ kind, baseUrl, apiKey: "k" }).testCall("un-modele");
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    },
  );

  test("une clé refusée donne un message lisible", async () => {
    fake = startFakeLlm({ apiKey: "la-bonne" });
    const result = await createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "la-mauvaise",
    }).testCall("un-modele");
    expect(result).toEqual({ ok: false, error: "Clé refusée par le Fournisseur (401)." });
  });

  test("un Fournisseur injoignable donne un message lisible", async () => {
    const result = await createProviderClient({
      kind: "openai-compatible",
      baseUrl: "http://127.0.0.1:9/v1",
      apiKey: "k",
    }).testCall("un-modele");
    expect(result).toEqual({
      ok: false,
      error: "Fournisseur injoignable à l'adresse http://127.0.0.1:9/v1.",
    });
  });
});

describe("test de sortie structurée (modèles « à tester »)", () => {
  test("réussit quand le modèle renvoie un JSON conforme au schéma demandé", async () => {
    fake = startFakeLlm({ reply: '{"categorie":"Factures","confiance":0.9}' });
    const client = createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    const result = await client.testStructuredOutput("llama3.1:8b");
    expect(result.ok).toBe(true);
    const sent = fake.requests.at(-1)?.body as { response_format?: { type: string } };
    expect(sent.response_format?.type).toBe("json_schema");
  });

  test("échoue avec un message clair quand le modèle répond en texte libre", async () => {
    fake = startFakeLlm({ reply: "Bonjour, je pense que c'est une facture." });
    const client = createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    expect(await client.testStructuredOutput("vieux-modele")).toEqual({
      ok: false,
      error:
        "Le modèle ne renvoie pas de sortie structurée conforme : il ne peut pas servir de modèle de décision.",
    });
  });
});

describe("classement des erreurs du Fournisseur", () => {
  const decisionReq = {
    system: "s",
    user: "u",
    temperature: 0,
    schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  } as unknown as Parameters<ReturnType<typeof createProviderClient>["decide"]>[1];

  test.each([
    [429, true],
    [503, true],
    [500, true],
    [401, false],
    [400, false],
  ])("HTTP %p → passagère : %p", async (status, transient) => {
    fake = startFakeLlm({ status, retryAfterSeconds: 42 });
    const r = await createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    }).decide("m", decisionReq);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.transient).toBe(transient);
      if (status === 429) expect(r.retryAfterMs).toBe(42_000);
    }
  });

  test("Fournisseur injoignable → passagère", async () => {
    const r = await createProviderClient({
      kind: "openai-compatible",
      baseUrl: "http://127.0.0.1:9/v1",
      apiKey: "k",
    }).decide("m", decisionReq);
    expect(r.ok === false && r.transient).toBe(true);
  });
});

describe("consommation remontée par les SDK", () => {
  const request = {
    system: "s",
    user: "u",
    temperature: 0,
    schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  } as unknown as Parameters<ReturnType<typeof createProviderClient>["decide"]>[1];

  test("OpenAI-compatible : jetons et coût annoncé (OpenRouter)", async () => {
    fake = startFakeLlm({ reply: "{}", usageCost: 0.0015 });
    const r = await createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    }).decide("m", request);
    expect(r.ok && r.usage).toEqual({ inputTokens: 5, outputTokens: 1, reportedCost: 0.0015 });
  });

  test("Anthropic : jetons d'entrée et de sortie", async () => {
    fake = startFakeLlm({ toolInput: {} });
    const r = await createProviderClient({ kind: "anthropic", baseUrl: fake.url, apiKey: "k" }).decide(
      "m",
      request,
    );
    expect(r.ok && r.usage).toEqual({ inputTokens: 50, outputTokens: 20 });
  });
});
