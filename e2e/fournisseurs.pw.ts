import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";

const KEY = "sk-local-cle-tres-secrete-WXYZ";
const NEW_KEY = "sk-local-nouvelle-cle-ABCD";
let fake: FakeLlmE2E;

test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-local-",
    reply: '{"categorie":"Factures","confiance":0.9}',
    models: [
      { id: "llama3.1:8b" },
      { id: "nomic-embed-text" },
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
});
test.afterEach(() => fake.stop());

test("Fournisseurs : créer, tester, valider un modèle, remplacer la clé sans la revoir, supprimer", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  await page.getByRole("link", { name: "Fournisseurs" }).click();
  await expect(page).toHaveURL(/#\/fournisseurs$/);

  await page.getByRole("button", { name: "Ajouter un Fournisseur" }).click();
  await page.getByLabel("Nom").fill("Local");
  await page.getByLabel("Type").selectOption("openai-compatible");
  await page.getByLabel("Adresse de l'API").fill(`${fake.url}/v1`);
  await page.getByLabel("Clé d'API").fill(KEY);
  await page.getByRole("button", { name: "Enregistrer" }).click();

  const card = page.getByRole("region", { name: "Local" });
  await expect(card).toContainText("••••WXYZ");
  await expect(page.locator("body")).not.toContainText(KEY);

  // Seuls les modèles de décision ou « à tester » sont proposés.
  const models = card.getByRole("list", { name: "Modèles" });
  await expect(models).toContainText("openai/gpt-4.1-mini");
  await expect(models).toContainText("llama3.1:8b");
  await expect(models).not.toContainText("nomic-embed-text");

  await card.getByRole("button", { name: "Tester openai/gpt-4.1-mini" }).click();
  await expect(card.getByRole("status")).toContainText(/OK.*ms/);

  await card.getByRole("button", { name: "Valider llama3.1:8b" }).click();
  await expect(card.getByRole("listitem").filter({ hasText: "llama3.1:8b" })).toContainText("choisissable");

  await card.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Nouvelle clé d'API").fill(NEW_KEY);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(card).toContainText("••••ABCD");
  await expect(page.locator("body")).not.toContainText(NEW_KEY);

  await page.reload();
  await expect(page.getByRole("region", { name: "Local" })).toContainText("••••ABCD");

  await page.getByRole("region", { name: "Local" }).getByRole("button", { name: "Supprimer" }).click();
  await page.getByRole("button", { name: "Confirmer la suppression" }).click();
  await expect(page.getByRole("region", { name: "Local" })).toHaveCount(0);
  await expect(page.getByText("Aucun Fournisseur")).toBeVisible();
});
