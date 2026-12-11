import { afterEach, describe, expect, test } from "bun:test";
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
];
const statuses = (o: { steps: { id: string; status: string }[] }) =>
  Object.fromEntries(o.steps.map((s) => [s.id, s.status]));

describe("assistant de premier lancement", () => {
  test("progression déduite des données ; une étape sautée peut être reprise", async () => {
    app = await startSignedInApp();
    let o = (await app.call("GET", "/api/onboarding")).json;
    // L'ordre part de ce que l'utilisateur connaît : sa Boîte d'abord, puis le modèle de langage.
    expect(o).toMatchObject({ complete: false, dismissed: false, current: "mailbox" });
    expect(o.steps.map((s: { id: string }) => s.id)).toEqual([
      "account",
      "mailbox",
      "provider",
      "profile",
      "activation",
    ]);
    expect(statuses(o)).toEqual({
      account: "done",
      provider: "todo",
      mailbox: "todo",
      profile: "todo",
      activation: "todo",
    });

    o = (await app.call("POST", "/api/onboarding/skip", { step: "mailbox" })).json;
    expect(o.current).toBe("provider");
    expect(statuses(o).mailbox).toBe("skipped");
    o = (await app.call("POST", "/api/onboarding/resume", { step: "mailbox" })).json;
    expect(o.current).toBe("mailbox");
    expect((await app.call("POST", "/api/onboarding/skip", { step: "inconnue" })).status).toBe(400);

    await app.call("POST", "/api/providers", {
      name: "OR",
      kind: "openai-compatible",
      baseUrl: "https://x/v1",
      apiKey: "k",
    });
    o = (await app.call("GET", "/api/onboarding")).json;
    expect(o.current).toBe("mailbox");

    o = (await app.call("POST", "/api/onboarding/dismiss")).json;
    expect(o.dismissed).toBe(true);
    o = (await app.call("POST", "/api/onboarding/restart")).json;
    expect(o.dismissed).toBe(false);
  });

  test("modèles de Profil : liste, puis création d'un Profil à partir d'un modèle", async () => {
    fake = startFakeLlm({ apiKey: "k", models: MODELS });
    app = await startSignedInApp();
    const templates = (await app.call("GET", "/api/profile-templates")).json;
    expect(templates.map((t: { id: string }) => t.id)).toEqual([
      "personnel",
      "professionnel",
      "independant",
      "vide",
    ]);
    expect(templates[0].categories).toContain("Administratif > Factures");

    const { json: provider } = await app.call("POST", "/api/providers", {
      name: "OR",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    const created = await app.call("POST", "/api/profiles/from-template", {
      templateId: "professionnel",
      name: "Travail",
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
    });
    expect(created.status).toBe(201);
    const profile = (await app.call("GET", `/api/profiles/${created.json.id}`)).json;
    expect(profile.name).toBe("Travail");
    expect(profile.version.content.categories.map((c: { name: string }) => c.name)).toContain("Clients");

    const bad = await app.call("POST", "/api/profiles/from-template", {
      templateId: "inconnu",
      name: "X",
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
    });
    expect(bad.status).toBe(400);
    expect(statuses((await app.call("GET", "/api/onboarding")).json).profile).toBe("done");
  });
});
