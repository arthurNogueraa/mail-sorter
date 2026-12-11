import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  fake = startFakeLlm({
    apiKey: "k",
    models: MODELS,
    // Le test de sortie structurée (validation d'un modèle) et la décision n'attendent pas la même réponse.
    reply: (body) =>
      JSON.stringify(body).includes('"confiance"')
        ? '{"categorie":"x","confiance":0.9}'
        : JSON.stringify({ scores: { pro: 0.7, pro_factures: 0.91 }, justification: "Facture EDF." }),
  });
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

describe("aperçu, essai et association à une Boîte", () => {
  const sample = {
    from: { name: "EDF", address: "factures@clients.edf.fr" },
    subject: "Votre facture de décembre",
    date: "2026-12-10T08:30:00Z",
    text: "Votre facture de 84,20 € est disponible.",
  };

  test("aperçu : prompt complet d'un contenu non enregistré, sans appel au modèle", async () => {
    const { app, content } = await setup();
    const before = fake?.requests.length ?? 0;
    const res = await app.call("POST", "/api/profiles/preview", { content: content(), email: sample });
    expect(res.status).toBe(200);
    expect(res.json.system).toContain("Pro > Factures");
    expect(res.json.user).toContain("Sujet : Votre facture de décembre");
    expect(fake?.requests.length).toBe(before);
  });

  test("aperçu : un contenu invalide renvoie la liste des problèmes", async () => {
    const { app, content } = await setup();
    const res = await app.call("POST", "/api/profiles/preview", {
      content: { ...content(), threshold: 3 },
      email: sample,
    });
    expect(res.status).toBe(400);
    expect(res.json.errors.join(" ")).toContain("seuil");
  });

  test("essai sur un email d'exemple : scores, Catégories retenues, justification et Action", async () => {
    const { app, content } = await setup();
    const res = await app.call("POST", "/api/profiles/try", { content: content(), email: sample });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      ok: true,
      retained: [{ id: "pro_factures", path: "Pro > Factures" }],
      justification: "Facture EDF.",
      action: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
    });
  });

  test("essai à partir d'un fichier .eml", async () => {
    const { app, content } = await setup();
    const eml = readFileSync(join(import.meta.dir, "fixtures/facture-edf.eml"), "utf8");
    const res = await app.call("POST", "/api/profiles/try", { content: content(), email: { eml } });
    expect(res.json.ok).toBe(true);
    const sent = fake?.requests.at(-1)?.body as { messages: { content: string }[] };
    expect(sent.messages[1]?.content).toContain("Votre facture de décembre");
  });

  test("associe un Profil à une Boîte (et le retire)", async () => {
    const { app, content } = await setup();
    const { json: profile } = await app.call("POST", "/api/profiles", { name: "Perso", content: content() });
    const { json: mailbox } = await app.call("POST", "/api/mailboxes", {
      name: "Perso",
      host: "imap.exemple.test",
      port: 993,
      security: "tls",
      username: "moi",
      password: "secret",
    });
    expect(mailbox.profile).toBeNull();
    const linked = await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: profile.id });
    expect(linked.json.profile).toEqual({ id: profile.id, name: "Perso" });
    expect((await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: 999 })).status).toBe(400);
    const unlinked = await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: null });
    expect(unlinked.json.profile).toBeNull();
  });
});
