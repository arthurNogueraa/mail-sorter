import { afterEach, describe, expect, test } from "bun:test";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
let fake: FakeLlm | undefined;
afterEach(() => {
  app?.close();
  fake?.stop();
});

describe("limites de débit par Fournisseur", () => {
  test("visibles et réglables : 60/min et 4 simultanés par défaut, 1 pour un Fournisseur local", async () => {
    app = await startSignedInApp();
    const remote = await app.call("POST", "/api/providers", {
      name: "OR",
      kind: "openai-compatible",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "k",
    });
    expect(remote.json.limits).toEqual({ perMinute: 60, concurrency: 4, custom: false });
    const local = await app.call("POST", "/api/providers", {
      name: "Ollama",
      kind: "openai-compatible",
      baseUrl: "http://localhost:11434/v1",
      apiKey: "k",
    });
    expect(local.json.limits).toEqual({ perMinute: 60, concurrency: 1, custom: false });
    const tuned = await app.call("PATCH", `/api/providers/${remote.json.id}`, {
      limits: { perMinute: 20, concurrency: 2 },
    });
    expect(tuned.json.limits).toEqual({ perMinute: 20, concurrency: 2, custom: true });
    expect(
      (
        await app.call("PATCH", `/api/providers/${remote.json.id}`, {
          limits: { perMinute: 0, concurrency: 2 },
        })
      ).status,
    ).toBe(400);
    const reset = await app.call("PATCH", `/api/providers/${remote.json.id}`, { limits: null });
    expect(reset.json.limits).toEqual({ perMinute: 60, concurrency: 4, custom: false });
  });

  test("appliquées à toutes les tâches : un Fournisseur limité à 1 ne reçoit jamais deux appels en même temps", async () => {
    fake = startFakeLlm({ reply: '{"categorie":"x","confiance":0.9}', delayMs: 80 });
    app = await startSignedInApp();
    const { json: p } = await app.call("POST", "/api/providers", {
      name: "Local",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    // 127.0.0.1 : Fournisseur local, donc un seul appel à la fois.
    await Promise.all(
      [1, 2, 3].map(() => app?.call("POST", `/api/providers/${p.id}/models/validate`, { model: "m" })),
    );
    expect(fake.peakConcurrency()).toBe(1);
  });
});
