import type { Page } from "@playwright/test";
import type { RunningApp } from "../binary-fixture";

export const ADMIN_PASSWORD = "mot-de-passe-admin-solide";

/** Crée le compte admin par l'écran de premier lancement. */
export async function signUp(page: Page, app: RunningApp): Promise<void> {
  await page.goto(app.baseURL);
  await page.getByLabel("Code de configuration").fill(app.setupCode());
  await page.getByLabel("Mot de passe administrateur").fill(ADMIN_PASSWORD);
  await page.getByLabel("Confirmer le mot de passe").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await page.getByRole("heading", { name: "Tableau de bord" }).waitFor();
}
