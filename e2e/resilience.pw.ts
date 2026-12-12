import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("résilience : écran en erreur isolé, coupure du serveur signalée puis reprise", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  const nav = page.getByRole("navigation", { name: "Navigation principale" });

  // Une réponse inattendue fait planter l'affichage de l'Activité : seul cet écran est remplacé.
  await page.route("**/api/dashboard", (route) => route.fulfill({ json: { mailboxes: null } }));
  await page.reload();
  const failure = page.getByRole("alert", { name: "Erreur d'affichage" });
  await expect(failure).toBeVisible();
  await expect(nav.getByRole("link", { name: "Boîtes", exact: true })).toBeVisible();
  await page.unroute("**/api/dashboard");
  await failure.getByRole("button", { name: "Réessayer" }).click();
  await expect(failure).toBeHidden();

  // Serveur injoignable : bandeau, puis retour automatique quand il répond de nouveau.
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await nav.getByRole("link", { name: "Boîtes", exact: true }).click();
  const banner = page.getByText("Connexion au serveur perdue. Nouvelle tentative automatique…");
  await expect(banner).toBeVisible();
  await page.unroute("**/api/**");
  await expect(banner).toBeHidden({ timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Boîtes" })).toBeVisible();

  // Liste lente : un squelette de chargement s'affiche au lieu d'un écran vide.
  await page.route("**/api/profiles", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await nav.getByRole("link", { name: "Règles de tri", exact: true }).click();
  await expect(page.getByRole("status", { name: "Chargement…" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Chargement…" })).toBeHidden({ timeout: 5000 });
});
