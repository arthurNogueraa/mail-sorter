import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("navigation : 4 entrées, palette ⌘K au clavier, état du tri, menu mobile", async ({ page, app }) => {
  await signUp(page, app);
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  for (const name of ["Activité", "Règles de tri", "Boîtes", "Réglages"])
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(nav.getByTestId("sorting-status")).toHaveText("Aucune Boîte active");

  // Palette : on tape sans accent, ↓ puis Entrée ouvre la deuxième commande correspondante.
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Palette de commandes" });
  await palette.getByRole("combobox", { name: "Commande" }).fill("reglages");
  await expect(palette.getByRole("option").first()).toHaveText(/^Réglages/);
  await expect(palette.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await palette.getByRole("combobox").fill("banc");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Banc d'essai" })).toHaveAttribute("aria-current", "page");

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();

  // Mobile : la navigation s'ouvre depuis « Menu » et se referme après un choix.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await nav.getByRole("link", { name: "Boîtes", exact: true }).click();
  await expect(nav).toBeHidden();
  await expect(page.getByRole("heading", { name: "Boîtes" })).toBeVisible();
});
