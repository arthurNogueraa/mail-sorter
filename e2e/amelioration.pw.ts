import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("rubrique Amélioration : visible par défaut, se masque depuis les Réglages sans perdre le Banc d'essai", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await nav.getByRole("link", { name: "Amélioration" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Amélioration" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Rien à améliorer pour l'instant" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Connexions IA" })).toBeVisible();
  if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/12-amelioration.png` });

  await page.goto(`${app.baseURL}/#/reglages`);
  await page.getByRole("checkbox", { name: "Afficher la rubrique Amélioration" }).uncheck();
  await expect(nav.getByRole("link", { name: "Amélioration" })).toHaveCount(0);
  // Le Banc d'essai revient sous les Règles de tri.
  await expect(nav.getByRole("link", { name: "Banc d'essai" })).toBeVisible();

  // Le choix est gardé par le serveur.
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Afficher la rubrique Amélioration" })).not.toBeChecked();
  await expect(nav.getByRole("link", { name: "Amélioration" })).toHaveCount(0);
});
