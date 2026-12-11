import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { GM_USER, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours de premier lancement sauté.");

let gm: GreenMailE2E | null = null;
let fake: FakeLlmE2E;
test.beforeAll(async () => {
  gm = await startGreenMail([]);
});
test.afterAll(() => gm?.stop());
test.beforeEach(async () => {
  fake = await startFakeLlm({ apiKey: "sk-or", reply: "{}", models: DECISION_MODELS });
});
test.afterEach(() => fake.stop());

test("Premiers pas : Fournisseur, Boîte, Profil depuis un modèle, activation en Mode simulation", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app, { keepOnboarding: true });
  const steps = page.getByRole("list", { name: "Étapes" });
  await expect(steps).toContainText("Compte administrateur (fait)");

  // Étape sautée puis reprise.
  await page.getByRole("button", { name: "Passer cette étape" }).click();
  await expect(steps).toContainText("Fournisseur (passé)");
  await page.getByRole("button", { name: "Reprendre l'étape Fournisseur" }).click();
  await expect(steps).toContainText("Fournisseur (à faire)");

  // Fournisseur, avec test de la clé.
  await page.getByLabel("Nom").fill("OR");
  await page.getByLabel("Adresse de l'API").fill(`${fake.url}/v1`);
  await page.getByLabel("Clé d'API").fill("sk-or-test");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("status")).toContainText("1 modèle de décision disponible");

  // Boîte, avec test de connexion et confiance dans le certificat.
  await page.getByLabel("Nom").fill("Perso");
  await page.getByLabel("Serveur IMAP").fill(gm.host);
  await page.getByLabel("Port", { exact: true }).fill(String(gm.imapsPort));
  await page.getByLabel("Sécurité").selectOption("tls");
  await page.getByLabel("Identifiant").fill(GM_USER.user);
  await page.getByLabel("Mot de passe", { exact: true }).fill(GM_USER.password);
  await page.getByRole("button", { name: "Tester la connexion" }).click();
  await page.getByRole("button", { name: "Faire confiance à ce certificat" }).click();
  await page.getByRole("button", { name: "Enregistrer" }).click();

  // Profil à partir du modèle « Indépendant / mixte ».
  const profile = page.getByRole("form", { name: "Profil à partir d'un modèle" });
  await profile.getByLabel(/Indépendant \/ mixte/).check();
  await profile.getByLabel("Nom du Profil").fill("Mixte");
  await expect(profile.getByLabel("Modèle de décision")).toHaveValue("openai/gpt-4.1-mini");
  await profile.getByRole("button", { name: "Créer le Profil" }).click();

  // Activation.
  await page.getByRole("button", { name: "Activer en Mode simulation" }).click();
  await expect(page.getByRole("heading", { name: "C'est prêt" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Premiers pas" })).toHaveCount(0);

  await page.goto(`${app.baseURL}/#/boites`);
  const card = page.getByRole("region", { name: "Perso" });
  await expect(card.getByRole("checkbox", { name: "Mode simulation" })).toBeChecked();
  await expect(card.getByLabel("Profil actif").locator("option:checked")).toHaveText("Mixte");
  await expect(card).toContainText("Simulation");
});
