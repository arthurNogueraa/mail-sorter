import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours de tri en arrière-plan sauté.");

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
    delayMs: 400,
  });
});
test.afterEach(() => fake.stop());

test("tri en arrière-plan : progression, app utilisable pendant le tri, arrêt", async ({ page, app }) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { mailbox } = await prepareMailbox(page, app, gm, fake);
  void mailbox;
  await appendE2E(
    gm,
    "INBOX",
    Array.from({ length: 10 }, (_, i) => `Facture ${i + 1}`),
  );

  await page.goto(`${app.baseURL}/#/boites`);
  const card = page.getByRole("region", { name: "Perso" });
  await card.getByRole("button", { name: "Trier maintenant" }).click();
  const progress = card.getByRole("status", { name: "Tri en cours" });
  await expect(progress).toContainText(/sur 10/);

  // Pendant le tri, la navigation reste disponible, et la tâche apparaît dans la barre latérale.
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("list", { name: "Tâches en cours" })).toBeVisible({ timeout: 6000 });
  if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/09-tri-en-cours.png` });
  await nav.getByRole("link", { name: "Réglages", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Boîtes", exact: true }).click();

  // Arrêt depuis la barre latérale : la tâche disparaît.
  await nav.getByRole("list", { name: "Tâches en cours" }).getByRole("button", { name: "Arrêter" }).click();
  await expect(nav.getByRole("list", { name: "Tâches en cours" })).toBeHidden({ timeout: 8000 });
});
