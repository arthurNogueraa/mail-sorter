import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours des coûts sauté.");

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
    usageCost: 0.5,
  });
});
test.afterEach(() => fake.stop());

test("coûts : budget réglé, prix d'un modèle, coût du mois et alerte au tableau de bord", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox } = await prepareMailbox(page, app, gm, fake);

  await page.goto(`${app.baseURL}/#/fournisseurs`);
  const card = page.getByRole("region", { name: "OR" });
  await card.getByRole("button", { name: "Modifier" }).click();
  await page.getByLabel("Budget mensuel ($)").fill("1.2");
  await page
    .getByRole("form", { name: "Modifier OR" })
    .getByRole("button", { name: "Enregistrer", exact: true })
    .click();

  const prices = card.getByRole("region", { name: "Prix des modèles" });
  await prices.getByLabel("Modèle").fill("openai/gpt-4.1-mini");
  await prices.getByLabel("Entrée").fill("0.4");
  await prices.getByLabel("Sortie").fill("1.6");
  await prices.getByRole("button", { name: "Ajouter ce prix" }).click();
  await expect(prices).toContainText("entrée 0,40 $ · sortie 1,60 $");

  await appendE2E(gm, "INBOX", ["Facture A", "Facture B"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);
  await page.reload();
  await expect(card.getByLabel("Budget")).toContainText("Ce mois : 1,00 $ sur un budget de 1,20 $");
  await expect(card.getByLabel("Budget")).toContainText("80 % du budget atteint");

  // Détail des coûts à côté des prix et budgets ; résumé et alerte de budget dans l'Activité.
  const costs = page.getByRole("region", { name: "Coûts du mois" });
  await expect(costs.getByRole("heading")).toContainText("Coût du mois : 1,00 $");
  await expect(costs.getByRole("table", { name: "Par Boîte" })).toContainText("Perso");
  await page.goto(`${app.baseURL}/#/`);
  await expect(page.getByTestId("today-summary")).toContainText("1,00 $ ce mois-ci");
  await expect(
    page.getByRole("list", { name: "Boîtes" }).getByRole("listitem", { name: "Perso" }),
  ).toContainText("Budget de « OR » à 83 %");
});
