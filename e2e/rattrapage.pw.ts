import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours de Rattrapage sauté.");

let gm: GreenMailE2E | null = null;
let fake: FakeLlmE2E;
test.beforeAll(async () => {
  gm = await startGreenMail([]);
});
test.afterAll(() => gm?.stop());
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    reply: JSON.stringify({ scores: { pro: 0.6, pro_factures: 0.95 }, justification: "Facture." }),
    models: DECISION_MODELS,
  });
});
test.afterEach(() => fake.stop());

test("Rattrapage : estimation, lancement, pause, reprise, puis fin du traitement", async ({ page, app }) => {
  test.setTimeout(120_000);
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  // Historique : deux emails reçus avant l'activation de la Boîte.
  await appendE2E(gm, "INBOX", ["Facture ancienne 1", "Facture ancienne 2"]);
  await prepareMailbox(page, app, gm, fake);

  await page.goto(`${app.baseURL}/#/boites`);
  const card = page.getByRole("region", { name: "Perso" });
  await card.getByText("Rattraper l'historique").click();
  const panel = card.getByRole("region", { name: "Rattrapage" });
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await panel.getByLabel("Depuis le").fill(yesterday);
  await panel.getByRole("button", { name: "Estimer" }).click();
  await expect(panel.getByRole("status")).toContainText("2 emails à traiter");
  await expect(panel).not.toContainText("Mode simulation est conseillé");

  await panel.getByRole("button", { name: "Lancer le Rattrapage" }).click();
  await expect(panel).toContainText("en cours · 0 / 2 emails");
  await panel.getByRole("button", { name: "Mettre en pause" }).click();
  await expect(panel).toContainText("en pause");
  await panel.getByRole("button", { name: "Reprendre" }).click();
  await expect(panel).toContainText("en cours");
  // Le planificateur traite le lot au tick suivant (15 s) ; l'écran se rafraîchit seul.
  await expect(panel).toContainText("terminé · 2 / 2 emails · 2 classés", { timeout: 60_000 });
});
