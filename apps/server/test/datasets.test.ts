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
export const CATEGORIES = [
  { id: "important", name: "Important", description: "Urgent.", parentId: null, target: { kind: "stay" } },
  { id: "pro", name: "Pro", description: "Travail.", parentId: null },
  { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
  { id: "newsletters", name: "Newsletters", description: "Lettres.", parentId: null },
];

export const eml = (subject: string, id: string, from = "EDF <factures@edf.fr>") =>
  [
    `From: ${from}`,
    "To: moi@exemple.fr",
    `Subject: ${subject}`,
    `Message-ID: <${id}@x.fr>`,
    "Date: Mon, 01 Dec 2026 10:00:00 +0000",
    "Content-Type: text/plain; charset=utf-8",
    "",
    `Corps de ${subject}.`,
    "",
  ].join("\r\n");

export async function datasetSetup() {
  fake = startFakeLlm({
    apiKey: "k",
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
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "k",
  });
  const content = {
    providerId: provider.id,
    model: MODEL,
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: CATEGORIES,
  };
  const { json: profile } = await app.call("POST", "/api/profiles", { name: "Perso", content });
  const { json: dataset } = await app.call("POST", "/api/datasets", {
    name: "Factures 2026",
    profileId: profile.id,
  });
  return { a: app, fake, provider, profile, dataset, content };
}

describe("Jeux de données", () => {
  test("gros .mbox : import en tâche de fond, progression visible, serveur disponible", async () => {
    const { a, dataset } = await datasetSetup();
    const one = (i: number) =>
      `From x Mon Dec  1 10:00:00 2026\n${eml(`Lettre ${i}`, `m${i}`).replace(/\r\n/g, "\n")}`;
    const form = new FormData();
    form.append("files", new File([Array.from({ length: 400 }, (_, i) => one(i)).join("\n")], "gros.mbox"));
    const started = await a.callForm(`/api/datasets/${dataset.id}/import/files`, form, { noWait: true });
    expect(started.status).toBe(202);
    const seen: { done: number; total: number | null }[] = [];
    let task = started.json;
    while (task.status === "running") {
      // Comme un navigateur qui interroge à intervalle : on laisse la boucle du serveur tourner entre deux appels.
      await Bun.sleep(2);
      task = (await a.call("GET", `/api/tasks/${task.id}`)).json;
      seen.push(task.progress);
    }
    // L'API a répondu pendant l'import : on a vu une progression intermédiaire.
    expect(seen.some((p) => p.done > 0 && p.done < 400)).toBe(true);
    expect(task).toMatchObject({ status: "done", result: { added: 400, duplicates: 0, failed: 0 } });
  });

  test("import de fichiers .eml et .mbox, doublons écartés, tableur selon l'arbre de Catégories", async () => {
    const { a, dataset } = await datasetSetup();
    expect(dataset).toMatchObject({
      name: "Factures 2026",
      profile: { name: "Perso" },
      total: 0,
      labeled: 0,
    });
    const form = new FormData();
    form.append("files", new File([eml("Facture janvier", "f1")], "f1.eml"));
    form.append("files", new File([eml("Lettre de décembre", "n1", "Le Monde <news@lemonde.fr>")], "n1.eml"));
    const mbox = `From x Mon Dec  1 10:00:00 2026\n${eml("Facture février", "f2").replace(/\r\n/g, "\n")}\nFrom x Mon Dec  1 10:00:00 2026\n${eml("Facture janvier", "f1").replace(/\r\n/g, "\n")}`;
    form.append("files", new File([mbox], "lot.mbox"));
    const imported = await a.callForm(`/api/datasets/${dataset.id}/import/files`, form);
    expect(imported.json).toEqual({ added: 3, duplicates: 1, failed: 0 });

    const sheet = (await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json;
    expect(
      sheet.columns.map((c: { id: string; group: string; depth: number }) => [c.id, c.group, c.depth]),
    ).toEqual([
      ["important", "Important", 0],
      ["pro", "Pro", 0],
      ["pro_factures", "Pro", 1],
      ["newsletters", "Newsletters", 0],
    ]);
    expect(sheet.rows).toHaveLength(3);
    expect(sheet.rows.map((r: { subject: string }) => r.subject).sort()).toEqual([
      "Facture février",
      "Facture janvier",
      "Lettre de décembre",
    ]);
    expect(sheet.rows[0]).toMatchObject({ labels: null, suggestion: null, expectedAction: null });
  });

  test("étiquetage : Action attendue recalculée, Catégorie inconnue refusée, compteurs", async () => {
    const { a, dataset } = await datasetSetup();
    const form = new FormData();
    form.append("files", new File([eml("Facture janvier", "f1")], "f1.eml"));
    form.append("files", new File([eml("Urgent", "u1")], "u1.eml"));
    await a.callForm(`/api/datasets/${dataset.id}/import/files`, form);
    const rows = (await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows as {
      id: number;
      subject: string;
    }[];
    const facture = rows.find((r) => r.subject === "Facture janvier") as { id: number };
    const urgent = rows.find((r) => r.subject === "Urgent") as { id: number };

    const labeled = await a.call("PUT", `/api/datasets/${dataset.id}/emails/${facture.id}`, {
      labels: ["pro_factures"],
    });
    expect(labeled.json).toMatchObject({
      labels: ["pro_factures"],
      expectedAction: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
    });
    const stay = await a.call("PUT", `/api/datasets/${dataset.id}/emails/${urgent.id}`, {
      labels: ["important"],
    });
    expect(stay.json.expectedAction).toEqual({ kind: "stay", reason: "category" });
    expect(
      (await a.call("PUT", `/api/datasets/${dataset.id}/emails/${urgent.id}`, { labels: ["inconnue"] }))
        .status,
    ).toBe(400);
    // Aucune Catégorie : l'email reste en place (étiquette « rien ne convient »), différent de « pas étiqueté ».
    const none = await a.call("PUT", `/api/datasets/${dataset.id}/emails/${urgent.id}`, { labels: [] });
    expect(none.json).toMatchObject({ labels: [], expectedAction: { kind: "stay" } });
    const cleared = await a.call("PUT", `/api/datasets/${dataset.id}/emails/${urgent.id}`, { labels: null });
    expect(cleared.json).toMatchObject({ labels: null, expectedAction: null });

    expect((await a.call("GET", "/api/datasets")).json[0]).toMatchObject({ total: 2, labeled: 1 });
    expect((await a.call("DELETE", `/api/datasets/${dataset.id}/emails/${urgent.id}`)).status).toBe(204);
    expect((await a.call("DELETE", `/api/datasets/${dataset.id}`)).status).toBe(204);
    expect((await a.call("GET", "/api/datasets")).json).toEqual([]);
  });

  test("épingler un email étiqueté comme Exemple épinglé : nouvelle Version du Profil", async () => {
    const { a, dataset, profile } = await datasetSetup();
    const form = new FormData();
    form.append("files", new File([eml("Facture janvier", "f1")], "f1.eml"));
    await a.callForm(`/api/datasets/${dataset.id}/import/files`, form);
    const [row] = (await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows;
    expect(
      (await a.call("POST", `/api/profiles/${profile.id}/pins`, { datasetEmailId: row.id })).status,
    ).toBe(400);
    await a.call("PUT", `/api/datasets/${dataset.id}/emails/${row.id}`, { labels: ["pro_factures"] });

    const pinned = await a.call("POST", `/api/profiles/${profile.id}/pins`, { datasetEmailId: row.id });
    expect(pinned.status).toBe(200);
    expect(pinned.json.version.number).toBe(2);
    expect(pinned.json.version.content.pinnedExamples).toEqual([
      {
        sourceId: row.id,
        email: {
          from: "EDF <factures@edf.fr>",
          subject: "Facture janvier",
          date: "2026-12-01T10:00:00.000Z",
          text: "Corps de Facture janvier.",
        },
        labels: ["pro_factures"],
      },
    ]);
    expect((await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows[0].pinnedIn).toEqual([
      { id: profile.id, name: "Perso" },
    ]);
    const unpinned = await a.call("DELETE", `/api/profiles/${profile.id}/pins/${row.id}`);
    expect(unpinned.json.version).toMatchObject({ number: 3, content: { pinnedExamples: [] } });
  });
});

describe("pré-étiquetage", () => {
  test("par un Profil, en tâche de fond : suggestions distinctes des étiquettes, comptées une fois validées", async () => {
    const { a, dataset, profile, fake: llm } = await datasetSetup();
    llm.set({
      reply: JSON.stringify({
        scores: { important: 0, pro: 0.7, pro_factures: 0.95, newsletters: 0 },
        justification: "Facture.",
      }),
    });
    const form = new FormData();
    form.append("files", new File([eml("Facture janvier", "f1")], "f1.eml"));
    form.append("files", new File([eml("Facture février", "f2")], "f2.eml"));
    await a.callForm(`/api/datasets/${dataset.id}/import/files`, form);
    const rows = (await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows as { id: number }[];
    await a.call("PUT", `/api/datasets/${dataset.id}/emails/${rows[0]?.id}`, { labels: ["important"] });

    const started = await a.call("POST", `/api/datasets/${dataset.id}/prelabel`, { profileId: profile.id });
    expect(started.status).toBe(202);
    let d = started.json;
    for (let i = 0; i < 100 && d.prelabel?.running; i++) {
      await Bun.sleep(20);
      d = (await a.call("GET", `/api/datasets/${dataset.id}`)).json;
    }
    // Seul l'email non étiqueté est pré-étiqueté.
    expect(d).toMatchObject({
      labeled: 1,
      suggested: 1,
      prelabel: { running: false, done: 1, total: 1, failed: 0 },
    });
    const sheet = (await a.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows as {
      id: number;
      labels: string[] | null;
      suggestion: { labels: string[]; profileId: number; version: number } | null;
    }[];
    const suggested = sheet.find((r) => r.suggestion) as (typeof sheet)[number];
    expect(suggested).toMatchObject({
      labels: null,
      suggestion: { labels: ["pro_factures"], profileId: profile.id, version: 1 },
    });

    const accepted = await a.call("POST", `/api/datasets/${dataset.id}/emails/${suggested.id}/accept`);
    expect(accepted.json).toMatchObject({ labels: ["pro_factures"], expectedAction: { kind: "move" } });
    expect((await a.call("GET", `/api/datasets/${dataset.id}`)).json).toMatchObject({
      labeled: 2,
      suggested: 0,
    });
  });
});
