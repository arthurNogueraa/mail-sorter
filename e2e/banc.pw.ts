import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { DECISION_MODELS, INPUT_DEFAULTS } from "./support/scenario";

let fake: FakeLlmE2E;
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    reply: JSON.stringify({
      scores: { important: 0, pro: 0.6, pro_factures: 0.95 },
      justification: "Facture.",
    }),
    models: DECISION_MODELS,
  });
});
test.afterEach(() => fake.stop());

const eml = (subject: string, id: string) =>
  [
    "From: EDF <factures@edf.fr>",
    "To: moi@exemple.fr",
    `Subject: ${subject}`,
    `Message-ID: <${id}@x.fr>`,
    "Date: Mon, 01 Dec 2026 10:00:00 +0000",
    "",
    `Corps de ${subject}.`,
    "",
  ].join("\r\n");

test("Banc d'essai : import de fichiers, étiquetage au clavier, pré-étiquetage validé, épinglage", async ({
  page,
  app,
}, info) => {
  await signUp(page, app);
  const provider = await (
    await page.request.post(`${app.baseURL}/api/providers`, {
      data: { name: "OR", kind: "openai-compatible", baseUrl: `${fake.url}/v1`, apiKey: "sk-or-test" },
    })
  ).json();
  await page.request.post(`${app.baseURL}/api/profiles`, {
    data: {
      name: "Tri",
      content: {
        providerId: provider.id,
        model: "openai/gpt-4.1-mini",
        fallback: null,
        temperature: 0,
        input: INPUT_DEFAULTS,
        instructions: "",
        masking: false,
        threshold: 0.6,
        strategy: { defaultTemplate: "{categorie}/{domaine}", fallbackFolder: null, domainAliases: {} },
        categories: [
          {
            id: "important",
            name: "Important",
            description: "Urgent.",
            parentId: null,
            target: { kind: "stay" },
          },
          { id: "pro", name: "Pro", description: "Travail.", parentId: null },
          { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
        ],
      },
    },
  });
  mkdirSync(info.outputDir, { recursive: true });
  const files = ["Facture janvier", "Urgent client", "Facture février"].map((s, i) => {
    const path = join(info.outputDir, `m${i}.eml`);
    writeFileSync(path, eml(s, `m${i}`));
    return path;
  });

  await page.getByRole("link", { name: "Banc d'essai" }).click();
  await page.getByLabel("Nom du Jeu de données").fill("Décembre");
  await page.getByRole("button", { name: "Créer" }).click();
  await page.getByLabel("Fichiers", { exact: true }).setInputFiles(files);
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByRole("status").first()).toContainText("3 email(s) ajouté(s)");

  const sheet = page.getByRole("table", { name: "Étiquetage" });
  // Colonnes groupées selon l'arbre : « Pro » couvre Pro et Factures.
  await expect(sheet.getByRole("columnheader", { name: "Pro", exact: true }).first()).toHaveAttribute(
    "colspan",
    "2",
  );

  // Clavier : « 3 » coche Factures sur la première ligne, ↓ puis « 1 » coche Important sur la deuxième.
  const first = sheet.getByRole("row", { name: "Facture janvier" });
  await first.focus();
  await page.keyboard.press("3");
  await expect(sheet.getByLabel("Action attendue pour « Facture janvier »")).toContainText(
    "Pro/Factures/edf.fr",
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("1");
  await expect(sheet.getByLabel("Action attendue pour « Urgent client »")).toContainText("rester en place");

  // Pré-étiquetage : la suggestion reste distincte, puis Entrée la valide.
  await page.getByRole("button", { name: "Lancer le pré-étiquetage" }).click();
  await expect(page.getByLabel("Progression du pré-étiquetage")).toContainText("Terminé : 1 / 1");
  await expect(sheet.getByLabel("Pro > Factures pour « Facture février » (suggéré)")).not.toBeChecked();
  await sheet.getByRole("row", { name: "Facture février" }).focus();
  await page.keyboard.press("Enter");
  await expect(sheet.getByLabel("Pro > Factures pour « Facture février »")).toBeChecked();

  // Épinglage dans le Profil de référence.
  await first.getByRole("button", { name: "Épingler" }).click();
  await expect(page.getByRole("status").first()).toContainText("Exemple épinglé");
  await expect(first.getByRole("button", { name: "Désépingler" })).toBeVisible();

  await page.getByRole("button", { name: "Fermer" }).click();
  await expect(page.getByRole("region", { name: "Décembre" })).toContainText("3 / 3 étiquetés");
});
