import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("Réglages : sections à leur adresse, fuseau choisi dans une liste, heure du résumé", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  await page.getByRole("link", { name: "Réglages", exact: true }).click();
  const sections = page.getByRole("navigation", { name: "Sections des Réglages" });
  await expect(sections.getByRole("link", { name: "Général" })).toHaveAttribute("aria-current", "page");

  await page.getByLabel("Fuseau horaire").selectOption("America/New_York");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Réglages généraux enregistrés." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Fuseau horaire")).toHaveValue("America/New_York");

  await sections.getByRole("link", { name: "Alertes" }).click();
  await expect(page).toHaveURL(/#\/reglages\/alertes$/);
  await expect(page.getByLabel("Heure du résumé")).toHaveValue("18");
  await page.getByLabel("Heure du résumé").selectOption({ label: "07 h 00" });
  await page.getByRole("button", { name: "Enregistrer les alertes" }).click();
  await page.reload();
  await expect(page.getByLabel("Heure du résumé")).toHaveValue("7");

  // La palette mène aussi aux sections.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Commande" }).fill("sauvegarde");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("form", { name: "Sauvegarde complète" })).toBeVisible();
});
