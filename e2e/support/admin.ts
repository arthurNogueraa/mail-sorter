import type { Page } from "@playwright/test";
import type { RunningApp } from "../binary-fixture";

export const ADMIN_PASSWORD = "mot-de-passe-admin-solide";

/**
 * Crée le compte admin par l'écran de premier lancement. L'assistant « Premiers pas » s'ouvre alors ;
 * sauf `keepOnboarding`, on le ferme (« Terminer plus tard ») pour arriver au tableau de bord.
 */
export async function signUp(
  page: Page,
  app: RunningApp,
  opts: { keepOnboarding?: boolean } = {},
): Promise<void> {
  await page.goto(app.baseURL);
  await page.getByLabel("Code de configuration").fill(app.setupCode());
  await page.getByLabel("Mot de passe administrateur").fill(ADMIN_PASSWORD);
  await page.getByLabel("Confirmer le mot de passe").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await page.getByRole("heading", { name: "Premiers pas" }).waitFor();
  if (opts.keepOnboarding) return;
  await page.getByRole("button", { name: "Terminer plus tard" }).click();
  await page.getByRole("heading", { name: "Activité", exact: true }).waitFor();
}
