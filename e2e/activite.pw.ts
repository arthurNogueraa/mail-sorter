import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail, subjectsE2E } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours Activité sauté.");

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

test("Activité : résumé, Boîtes, filtres, recherche, clavier, Pourquoi, annulation et correction", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox, profile } = await prepareMailbox(page, app, gm, fake, { simulation: false });
  const dataset = await api("post", "/api/datasets", { name: "Corrections", profileId: profile.id });
  await appendE2E(gm, "INBOX", ["Facture janvier", "Facture février"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);

  await page.goto(`${app.baseURL}/#/`);
  await page.reload();
  await expect(page.getByTestId("today-summary")).toContainText("2 rangés");
  const pill = page.getByRole("list", { name: "Boîtes" }).getByRole("listitem", { name: "Perso" });
  await expect(pill).toContainText("Automatique");
  await expect(pill).toContainText("Profil : Tri");

  // Liste : la plus récente est choisie d'emblée ; j descend d'une ligne.
  const list = page.getByRole("region", { name: "Emails triés" });
  const rows = list.locator(".decision-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("j");
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");

  // Filtres et recherche.
  await list.getByRole("button", { name: "À vérifier", exact: true }).click();
  await expect(list).toContainText("Aucun email dans cette vue.");
  await list.getByRole("button", { name: "Rangés", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("/");
  await page.keyboard.type("janvier");
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await rows.first().click();

  const detail = page.getByRole("complementary", { name: "Détail de la décision" });
  await expect(detail).toContainText("Rangé dans Pro > Factures");
  await expect(detail).toContainText("Facture EDF du mois.");
  await expect(detail).toContainText("Version 1");
  await detail.getByText("Ce qui a été envoyé au modèle").click();
  await expect(detail.getByRole("region", { name: "Message envoyé" })).toContainText(
    "Sujet : Facture janvier",
  );

  await detail.getByRole("button", { name: "Annuler le rangement" }).click();
  await detail.getByRole("button", { name: "Confirmer l'annulation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rangement annulé" })).toBeVisible();
  expect(await subjectsE2E(gm, "INBOX")).toEqual(["Facture janvier"]);

  // Après l'annulation, l'UI propose d'ajouter la correction au Banc d'essai avec les bonnes Catégories.
  await list.getByRole("button", { name: "Tout", exact: true }).click();
  await rows.first().click();
  await expect(detail).toContainText("annulée");
  const correction = detail.getByRole("form", { name: "Ajouter au Jeu de données" });
  await expect(correction).toContainText("Corriger");
  await correction.getByLabel("Pro", { exact: true }).check();
  await correction.getByRole("button", { name: "Ajouter au Jeu de données" }).click();
  await expect(correction.getByRole("status")).toHaveText("Ajouté au Jeu de données.");
  const sheet = await (await page.request.get(`${app.baseURL}/api/datasets/${dataset.id}/rows`)).json();
  expect(sheet.rows).toMatchObject([{ subject: "Facture janvier", labels: ["pro"] }]);
});
