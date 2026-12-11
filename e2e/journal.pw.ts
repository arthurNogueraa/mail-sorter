import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail, subjectsE2E } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours journal sauté.");

let gm: GreenMailE2E | null = null;
let fake: FakeLlmE2E;
test.beforeAll(async () => {
  gm = await startGreenMail([]);
});
test.afterAll(() => gm?.stop());
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    reply: JSON.stringify({
      scores: { pro: 0.6, pro_factures: 0.95 },
      justification: "Facture EDF du mois.",
    }),
    models: DECISION_MODELS,
  });
});
test.afterEach(() => fake.stop());

test("tableau de bord, journal filtré, détail d'une décision et Annulation", async ({ page, app }) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox, profile } = await prepareMailbox(page, app, gm, fake, { simulation: false });
  const dataset = await api("post", "/api/datasets", { name: "Corrections", profileId: profile.id });
  await appendE2E(gm, "INBOX", ["Facture janvier", "Facture février"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);

  // Tableau de bord.
  await page.goto(`${app.baseURL}/#/`);
  await page.reload();
  const card = page.getByRole("region", { name: "Perso" });
  await expect(card).toContainText("Mode réel");
  await expect(card).toContainText("Profil : Tri");
  await expect(page.getByRole("region", { name: "Aujourd'hui" })).toContainText("2 rangés");

  // Journal filtré.
  await page.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByLabel("Recherche (expéditeur ou sujet)").fill("janvier");
  await page.getByRole("button", { name: "Filtrer" }).click();
  const rows = page.getByRole("table", { name: "Décisions" }).getByRole("row");
  await expect(rows).toHaveCount(2); // en-tête + 1 décision
  await rows.nth(1).getByRole("button", { name: "Facture janvier" }).click();

  const detail = page.getByRole("region", { name: "Détail de la décision" });
  await expect(detail).toContainText("Pro > Factures");
  await expect(detail).toContainText("Facture EDF du mois.");
  await expect(detail).toContainText("Version 1");
  await expect(detail.getByRole("region", { name: "Message envoyé" })).toContainText(
    "Sujet : Facture janvier",
  );

  await detail.getByRole("button", { name: "Annuler l'Action" }).click();
  await detail.getByRole("button", { name: "Confirmer l'Annulation" }).click();
  await expect(detail.getByRole("status")).toContainText("Action annulée");
  await expect(detail).toContainText("annulée");
  expect(await subjectsE2E(gm, "INBOX")).toEqual(["Facture janvier"]);

  // Après l'Annulation, l'UI propose d'ajouter la correction au Banc d'essai avec les bonnes Catégories.
  const correction = detail.getByRole("form", { name: "Ajouter au Jeu de données" });
  await expect(correction).toContainText("Corriger");
  await correction.getByLabel("Pro", { exact: true }).check();
  await correction.getByRole("button", { name: "Ajouter au Jeu de données" }).click();
  await expect(correction.getByRole("status")).toHaveText("Ajouté au Jeu de données.");
  const sheet = await (await page.request.get(`${app.baseURL}/api/datasets/${dataset.id}/rows`)).json();
  expect(sheet.rows).toMatchObject([{ subject: "Facture janvier", labels: ["pro"] }]);
});
