import { join } from "node:path";
import { expect, launchApp, test } from "./binary-fixture";
import { ADMIN_PASSWORD, signUp } from "./support/admin";

test("sauvegarde complète : téléchargée depuis une installation, restaurée sur une installation vierge", async ({
  page,
  app,
  browser,
}, info) => {
  test.setTimeout(90_000);
  await signUp(page, app);
  await page.request.post(`${app.baseURL}/api/providers`, {
    data: { name: "Mon Fournisseur", kind: "anthropic", apiKey: "sk-ant-cle-9876" },
  });

  await page.getByRole("link", { name: "Réglages" }).click();
  await page
    .getByRole("navigation", { name: "Sections des Réglages" })
    .getByRole("link", { name: "Sauvegarde" })
    .click();
  const backup = page.getByRole("form", { name: "Sauvegarde complète" });
  await backup.getByLabel("Phrase de passe (12 caractères minimum)").fill("ma phrase de passe secrète");
  await backup.getByLabel("Confirmer la phrase de passe").fill("ma phrase de passe secrète");
  await backup.getByLabel("Mot de passe administrateur").fill(ADMIN_PASSWORD);
  const download = page.waitForEvent("download");
  await backup.getByRole("button", { name: "Télécharger la sauvegarde" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^mail-sorter-\d{12}\.msbackup$/);
  const path = join(info.outputDir, "s.msbackup");
  await file.saveAs(path);
  await expect(backup.getByRole("status")).toContainText("Sauvegarde téléchargée");

  // Seconde installation, vierge : restauration depuis l'écran de premier lancement.
  const second = await launchApp();
  const context = await browser.newContext();
  const page2 = await context.newPage();
  try {
    await page2.goto(second.app.baseURL);
    await page2.getByRole("button", { name: "Restaurer une sauvegarde à la place" }).click();
    const restore = page2.getByRole("form", { name: "Restaurer une sauvegarde" });
    await restore.getByLabel("Fichier de sauvegarde (.msbackup)").setInputFiles(path);
    await restore.getByLabel("Phrase de passe de la sauvegarde").fill("pas la bonne phrase");
    await restore.getByLabel("Code de configuration").fill(second.app.setupCode());
    await restore.getByRole("button", { name: "Restaurer" }).click();
    await expect(restore.getByRole("alert")).toContainText("Phrase de passe incorrecte");
    await restore.getByLabel("Phrase de passe de la sauvegarde").fill("ma phrase de passe secrète");
    await restore.getByRole("button", { name: "Restaurer" }).click();
    await page2.getByRole("button", { name: "Aller à la connexion" }).click();

    await page2.getByLabel("Mot de passe").fill(ADMIN_PASSWORD);
    await page2.getByRole("button", { name: "Se connecter" }).click();
    await page2.getByRole("link", { name: "Fournisseurs" }).click();
    const card = page2.getByRole("region", { name: "Mon Fournisseur" });
    await expect(card).toContainText("••••9876");
  } finally {
    await context.close();
    second.stop();
  }
});
