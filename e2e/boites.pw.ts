import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { GM_USER, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours Boîtes (GreenMail) sauté.");

let gm: GreenMailE2E | null = null;
test.beforeAll(async () => {
  gm = await startGreenMail(["Tri", "Été à trier"]);
});
test.afterAll(() => gm?.stop());

test("Boîtes : tester, épingler le certificat, choisir les dossiers dans l'arborescence, changer le mot de passe", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  await page.getByRole("link", { name: "Boîtes" }).click();
  await expect(page).toHaveURL(/#\/boites$/);

  await page.getByRole("button", { name: "Ajouter une Boîte" }).click();
  await page.getByLabel("Nom").fill("Test");
  await page.getByLabel("Serveur IMAP").fill(gm.host);
  await page.getByLabel("Port", { exact: true }).fill(String(gm.imapsPort));
  await page.getByLabel("Sécurité").selectOption("tls");
  await page.getByLabel("Identifiant").fill(GM_USER.user);
  await page.getByLabel("Mot de passe", { exact: true }).fill(GM_USER.password);

  await page.getByRole("button", { name: "Tester la connexion" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Certificat non reconnu");
  await expect(alert).toContainText(/([0-9A-F]{2}:){31}[0-9A-F]{2}/);
  await page.getByRole("button", { name: "Faire confiance à ce certificat" }).click();

  const tree = page.getByRole("group", { name: "Dossiers" });
  await expect(tree).toContainText("Été à trier");
  await expect(page.getByRole("checkbox", { name: "Surveiller INBOX" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Surveiller Été à trier" }).check();
  await page.getByLabel("Dossier racine").selectOption("Tri");
  await page.getByRole("button", { name: "Enregistrer" }).click();

  const card = page.getByRole("region", { name: "Test" });
  await expect(card).toContainText("INBOX, Été à trier");
  await expect(card).toContainText("Tri");
  await expect(card).toContainText("certificat épinglé");
  await expect(card).toContainText("Sans Profil");
  await expect(page.locator("body")).not.toContainText(GM_USER.password);

  await card.getByRole("button", { name: "Tester" }).click();
  await expect(card.getByRole("status")).toContainText("Connexion réussie");

  await card.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Nouveau mot de passe").fill("un-autre-mot-de-passe");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("body")).not.toContainText("un-autre-mot-de-passe");
  await page.reload();
  await expect(page.getByRole("region", { name: "Test" })).toContainText("INBOX, Été à trier");
});
