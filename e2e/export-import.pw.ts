import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { DECISION_MODELS, INPUT_DEFAULTS } from "./support/scenario";

let fake: FakeLlmE2E;
test.beforeEach(async () => {
  fake = await startFakeLlm({ apiKey: "sk-or", reply: "{}", models: DECISION_MODELS });
});
test.afterEach(() => fake.stop());

test("Profils : export YAML puis import comme nouvelle Version ou nouveau Profil", async ({
  page,
  app,
}, info) => {
  await signUp(page, app);
  const api = (method: "post", path: string, data: unknown) =>
    page.request[method](`${app.baseURL}${path}`, { data }).then((r) => r.json());
  const provider = await api("post", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-or-test",
  });
  await api("post", "/api/profiles", {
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
      categories: [{ id: "pro", name: "Pro", description: "Travail.", parentId: null }],
    },
  });

  await page.goto(`${app.baseURL}/#/profils`);
  const card = page.getByRole("region", { name: "Tri" });
  const download = page.waitForEvent("download");
  await card.getByRole("link", { name: "Exporter" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("tri-v1.mail-sorter.yaml");
  const path = join(info.outputDir, "tri.yaml");
  await file.saveAs(path);
  const yaml = readFileSync(path, "utf8");
  expect(yaml).toContain("formatVersion: 1");
  expect(yaml).not.toContain("sk-or-test");

  // Même nom : par défaut, nouvelle Version du Profil existant.
  writeFileSync(path, yaml.replace('instructions: ""', 'instructions: "Consigne importée."'));
  await page.getByRole("button", { name: "Importer un Profil" }).click();
  const importer = page.getByRole("region", { name: "Importer un Profil" });
  await importer.getByLabel("Fichier exporté (YAML ou JSON)").setInputFiles(path);
  const summary = importer.getByRole("form", { name: "Résumé de l'import" });
  await expect(summary).toContainText("Tri (Version 1)");
  await expect(summary.getByLabel("Fournisseur local pour « OR »")).toHaveValue(String(provider.id));
  await expect(summary.getByLabel("Ajouter comme nouvelle Version de « Tri »")).toBeChecked();
  await summary.getByRole("button", { name: "Importer" }).click();
  await expect(page.getByRole("region", { name: "Tri" })).toContainText("Version 2");

  // Puis comme nouveau Profil.
  await page.getByRole("button", { name: "Importer un Profil" }).click();
  await importer.getByLabel("Fichier exporté (YAML ou JSON)").setInputFiles(path);
  await summary.getByLabel("Importer comme nouveau Profil « Tri (importé) »").check();
  await summary.getByRole("button", { name: "Importer" }).click();
  await expect(page.getByRole("region", { name: "Tri (importé)" })).toContainText("Version 1");
});
