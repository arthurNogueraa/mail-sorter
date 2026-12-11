import { expect, test } from "./binary-fixture";

const PASSWORD = "mot-de-passe-admin-solide";

test("premier lancement : code de configuration → compte admin → déconnexion → connexion", async ({
  page,
  app,
}) => {
  await page.goto(app.baseURL);
  await expect(page.getByRole("heading", { name: "Bienvenue dans mail-sorter" })).toBeVisible();

  await page.getByLabel("Code de configuration").fill("AAAA-BBBB-CCCC");
  await page.getByLabel("Mot de passe administrateur").fill(PASSWORD);
  await page.getByLabel("Confirmer le mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(page.getByRole("alert")).toContainText("Code de configuration invalide");

  await page.getByLabel("Code de configuration").fill(app.setupCode());
  await page.getByRole("button", { name: "Créer le compte" }).click();
  // L'assistant « Premiers pas » s'ouvre ; une fois fermé, il ne revient plus (même après reconnexion).
  await expect(page.getByRole("heading", { name: "Premiers pas" })).toBeVisible();
  await page.getByRole("button", { name: "Terminer plus tard" }).click();
  await expect(page.getByRole("heading", { name: "Activité", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();

  await page.getByLabel("Mot de passe").fill("pas-le-bon");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("alert")).toContainText("Mot de passe incorrect");

  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("heading", { name: "Activité", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Activité", exact: true })).toBeVisible();
});
