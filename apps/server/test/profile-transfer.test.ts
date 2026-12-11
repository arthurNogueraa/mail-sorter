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
const MODEL = "openai/gpt-4.1-mini";

async function setup() {
  fake = startFakeLlm({
    apiKey: "sk-secret-cle",
    models: [
      {
        id: MODEL,
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
  app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OpenRouter",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-secret-cle",
  });
  const content = {
    providerId: provider.id,
    model: MODEL,
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "Mon comptable est important.",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: [
      {
        id: "important",
        name: "Important",
        description: "Urgent.",
        parentId: null,
        target: { kind: "stay" },
      },
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro", threshold: 0.8 },
    ],
  };
  const { json: profile } = await app.call("POST", "/api/profiles", { name: "Perso", content });
  return { a: app, provider, profile, content };
}

describe("export et import des Profils", () => {
  test("export YAML téléchargeable, versionné, sans secret ; Version historique exportable", async () => {
    const { a, profile, content } = await setup();
    await a.call("PUT", `/api/profiles/${profile.id}`, {
      name: "Perso",
      content: { ...content, threshold: 0.7 },
    });
    const r = await a.call("GET", `/api/profiles/${profile.id}/export`);
    expect(r.status).toBe(200);
    expect(r.text).toContain("formatVersion: 1");
    expect(r.text).toContain("sourceVersion: 2");
    expect(r.text).toContain("name: OpenRouter");
    expect(r.text).not.toContain("sk-secret-cle");
    expect(r.text).not.toContain("providerId");
    const old = await a.call("GET", `/api/profiles/${profile.id}/export?version=1`);
    expect(old.text).toContain("sourceVersion: 1");
    expect(old.text).toContain("threshold: 0.6");
    expect((await a.call("GET", `/api/profiles/${profile.id}/export?version=9`)).status).toBe(404);
  });

  test("aller-retour : export → import comme nouveau Profil redonne le même contenu", async () => {
    const { a, profile, provider, content } = await setup();
    const yaml = (await a.call("GET", `/api/profiles/${profile.id}/export`)).text;

    const preview = await a.call("POST", "/api/profiles/import/preview", { text: yaml });
    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({
      name: "Perso",
      provider: { name: "OpenRouter", type: "openai-compatible" },
      model: MODEL,
      suggestedProviderId: provider.id,
      conflict: { id: profile.id, name: "Perso" },
      categories: ["Important", "Pro", "Pro > Factures"],
      pinnedExamples: 0,
    });

    const imported = await a.call("POST", "/api/profiles/import", {
      text: yaml,
      providerId: provider.id,
      mode: "new",
    });
    expect(imported.status).toBe(201);
    expect(imported.json.name).toBe("Perso (importé)");
    expect(imported.json.version.content).toEqual(content);
  });

  test("import comme nouvelle Version d'un Profil existant ; JSON accepté", async () => {
    const { a, profile, provider, content } = await setup();
    const { json: other } = await a.call("POST", "/api/profiles", {
      name: "Autre",
      content: { ...content, instructions: "Autre consigne." },
    });
    const yaml = (await a.call("GET", `/api/profiles/${other.id}/export`)).text;
    const asJson = JSON.stringify(Bun.YAML.parse(yaml));
    const r = await a.call("POST", "/api/profiles/import", {
      text: asJson,
      providerId: provider.id,
      mode: "new-version",
      targetProfileId: profile.id,
    });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ id: profile.id, name: "Perso", version: { number: 2 } });
    expect(r.json.version.content.instructions).toBe("Autre consigne.");
  });

  test("refus clairs : format plus récent, fichier illisible, modèle absent chez le Fournisseur choisi", async () => {
    const { a, profile, provider } = await setup();
    const yaml = (await a.call("GET", `/api/profiles/${profile.id}/export`)).text;
    const newer = await a.call("POST", "/api/profiles/import/preview", {
      text: yaml.replace("formatVersion: 1", "formatVersion: 99"),
    });
    expect(newer.status).toBe(400);
    expect(newer.json.error).toContain("mettez l'application à jour");
    expect((await a.call("POST", "/api/profiles/import/preview", { text: "{ pas: [du yaml" })).status).toBe(
      400,
    );
    const wrongModel = await a.call("POST", "/api/profiles/import", {
      text: yaml.replace(`model: ${MODEL}`, "model: modele-inexistant"),
      providerId: provider.id,
      mode: "new",
    });
    expect(wrongModel.status).toBe(422);
  });

  test("Fournisseur présélectionné par type quand aucun n'a le même nom", async () => {
    const { a, profile, provider } = await setup();
    const yaml = (await a.call("GET", `/api/profiles/${profile.id}/export`)).text.replace(
      "name: OpenRouter",
      "name: Ailleurs",
    );
    const preview = (await a.call("POST", "/api/profiles/import/preview", { text: yaml })).json;
    expect(preview.suggestedProviderId).toBe(provider.id);
    expect(preview.providers).toEqual([
      { id: provider.id, name: "OpenRouter", type: "openai-compatible", match: "type" },
    ]);
  });
});
