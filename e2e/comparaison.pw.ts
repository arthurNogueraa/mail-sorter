import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { INPUT_DEFAULTS } from "./support/scenario";

const decisionModel = (id: string) => ({
  id,
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
  supported_parameters: ["structured_outputs"],
});
let fake: FakeLlmE2E;
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    models: [decisionModel("bon-modele"), decisionModel("mauvais-modele")],
    // Le bon modèle range les factures ; le mauvais met tout en Newsletters.
    reply: (body) => {
      const b = body as { model: string; messages: { role: string; content: string }[] };
      const user = b.messages.find((m) => m.role === "user")?.content ?? "";
      const good = b.model === "bon-modele" && user.includes("Facture");
      return JSON.stringify({
        scores: { pro: 0, pro_factures: good ? 0.95 : 0, newsletters: good ? 0 : 0.9 },
        justification: "Test.",
      });
    },
  });
});
test.afterEach(() => fake.stop());

/** Compte admin, Fournisseur, Profils « Bon », « Bon bis » (même modèle) et « Mauvais », Jeu de 60 emails étiquetés. */
async function prepare(page: import("@playwright/test").Page, app: import("./binary-fixture").RunningApp) {
  await signUp(page, app);
  const post = (path: string, data: unknown) =>
    page.request.post(`${app.baseURL}${path}`, { data }).then((r) => r.json());
  const provider = await post("/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-or-test",
  });
  await page.request.patch(`${app.baseURL}/api/providers/${provider.id}`, {
    data: { limits: { perMinute: 10000, concurrency: 8 } },
  });
  const content = (model: string) => ({
    providerId: provider.id,
    model,
    fallback: null,
    temperature: 0,
    input: INPUT_DEFAULTS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: { defaultTemplate: "{categorie}/{domaine}", fallbackFolder: null, domainAliases: {} },
    categories: [
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      { id: "newsletters", name: "Newsletters", description: "Lettres.", parentId: null },
    ],
  });
  const good = await post("/api/profiles", { name: "Bon", content: content("bon-modele") });
  await post("/api/profiles", { name: "Mauvais", content: content("mauvais-modele") });
  const dataset = await post("/api/datasets", { name: "Soixante", profileId: good.id });
  const multipart: Record<string, { name: string; mimeType: string; buffer: Buffer }> = {};
  const files = Array.from({ length: 60 }, (_, i) => {
    const subject = i % 2 ? `Lettre ${i}` : `Facture ${i}`;
    const from = i % 2 ? "news@lemonde.fr" : "factures@edf.fr";
    return {
      name: `m${i}.eml`,
      mimeType: "message/rfc822",
      buffer: Buffer.from(`From: ${from}\r\nSubject: ${subject}\r\nMessage-ID: <m${i}@x>\r\n\r\nCorps.\r\n`),
    };
  });
  for (const f of files) {
    multipart.files = f;
    const task = await (
      await page.request.post(`${app.baseURL}/api/datasets/${dataset.id}/import/files`, { multipart })
    ).json();
    // Import en tâche de fond : on attend qu'il soit fini avant de lire le Jeu de données.
    await expect
      .poll(async () => (await (await page.request.get(`${app.baseURL}/api/tasks/${task.id}`)).json()).status)
      .toBe("done");
  }
  const { rows } = await (await page.request.get(`${app.baseURL}/api/datasets/${dataset.id}/rows`)).json();
  for (const r of rows as { id: number; subject: string }[]) {
    await page.request.put(`${app.baseURL}/api/datasets/${dataset.id}/emails/${r.id}`, {
      data: { labels: r.subject.startsWith("Facture") ? ["pro_factures"] : ["newsletters"] },
    });
  }

  await post("/api/profiles", { name: "Bon bis", content: content("bon-modele") });
}

test("Comparaison : verdict, scores, carte de chaleur, matrice des Actions et seuils calibrés", async ({
  page,
  app,
}) => {
  test.setTimeout(90_000);
  await prepare(page, app);
  await page.getByRole("link", { name: "Banc d'essai" }).click();
  await page.getByRole("region", { name: "Soixante" }).getByRole("button", { name: "Ouvrir" }).click();
  await page.getByRole("button", { name: "Comparer", exact: true }).click();
  const panel = page.getByRole("region", { name: "Comparaison de Profils" });
  await panel.getByLabel("Bon", { exact: true }).check();
  await panel.getByLabel("Mauvais").check();
  await panel.getByRole("button", { name: "Lancer la Comparaison" }).click();

  await expect(panel.getByLabel("Verdict")).toContainText("« Bon » range le mieux", { timeout: 60_000 });
  await expect(panel).toContainText("Moins de 100 emails");
  const scores = panel.getByRole("table", { name: "Scores par Profil" });
  await expect(scores.getByRole("row", { name: /Bon/ })).toContainText("100 %");
  await expect(scores.getByRole("row", { name: /Mauvais/ })).toContainText("50 %");
  await expect(panel.getByRole("table", { name: "F1 par Catégorie et par Profil" })).toContainText(
    "Factures",
  );
  await panel.getByLabel("Profil de la matrice").selectOption({ label: "Mauvais" });
  await expect(panel.getByRole("table", { name: "Matrice des Actions" })).toContainText("Newsletters/edf.fr");

  // Seuils calibrés : le bon modèle ne se trompe jamais sur Factures, un seuil plus bas garde 100 % de précision.
  const calibration = panel.getByRole("region", { name: "Seuils calibrés" });
  await expect(calibration.getByLabel("Appliquer le seuil proposé pour Pro > Factures")).toBeChecked();
  await calibration.getByRole("button", { name: "Appliquer les seuils proposés" }).click();
  await expect(calibration.getByRole("status")).toContainText("Version 2 de « Bon » créée");
});

test("Pas de différence démontrée : relance avec 3 passes et taux de stabilité", async ({ page, app }) => {
  test.setTimeout(90_000);
  await prepare(page, app);
  await page.getByRole("link", { name: "Banc d'essai" }).click();
  await page.getByRole("region", { name: "Soixante" }).getByRole("button", { name: "Ouvrir" }).click();
  await page.getByRole("button", { name: "Comparer", exact: true }).click();
  const panel = page.getByRole("region", { name: "Comparaison de Profils" });
  await panel.getByLabel("Bon", { exact: true }).check();
  await panel.getByLabel("Bon bis").check();
  await panel.getByRole("button", { name: "Lancer la Comparaison" }).click();
  await expect(panel.getByLabel("Verdict")).toContainText("Pas de différence démontrée", { timeout: 60_000 });
  await panel.getByRole("button", { name: "Relancer avec 3 passes" }).click();
  const scores = panel.getByRole("table", { name: "Scores par Profil" });
  await expect(scores.getByRole("columnheader", { name: "Stabilité (3 passes)" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(scores.getByRole("row", { name: /Bon bis/ })).toContainText("100 %");
});
