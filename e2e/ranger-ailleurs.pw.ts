import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail, subjectsE2E } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours « Ranger ailleurs » sauté.");

let gm: GreenMailE2E | null = null;
let fake: FakeLlmE2E;
test.beforeAll(async () => {
  gm = await startGreenMail([]);
});
test.afterAll(() => gm?.stop());
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    models: DECISION_MODELS,
    // « Devis » : le modèle hésite (scores sous le seuil) ; le reste est une facture sûre.
    reply: (body) =>
      JSON.stringify(
        JSON.stringify(body).includes("Devis")
          ? { scores: { pro: 0.45, pro_factures: 0.3 }, justification: "Pas assez sûr." }
          : { scores: { pro: 0.6, pro_factures: 0.95 }, justification: "Facture du mois." },
      ),
  });
});
test.afterEach(() => fake.stop());

test("Ranger ailleurs : Entrée accepte la suggestion, Annuler rétablit, touches 1–9 et palette", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox, profile } = await prepareMailbox(page, app, gm, fake, { simulation: false });
  await appendE2E(gm, "INBOX", ["Facture mars", "Devis cuisine"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);
  const decision = async (subject: string) =>
    (
      await (await page.request.get(`${app.baseURL}/api/decisions?q=${encodeURIComponent(subject)}`)).json()
    )[0];
  const examples = async () =>
    (await (await page.request.get(`${app.baseURL}/api/profiles/${profile.id}`)).json()).version.content
      .pinnedExamples ?? [];

  await page.goto(`${app.baseURL}/#/`);
  await page.reload();
  const list = page.getByRole("region", { name: "Emails triés" });
  const detail = page.getByRole("complementary", { name: "Détail de la décision" });
  const toast = page.getByRole("status").filter({ hasText: "Rangé dans" });

  // À vérifier : Entrée accepte la suggestion (la Catégorie au meilleur score).
  await list.getByRole("button", { name: "À vérifier", exact: true }).click();
  await expect(list.locator(".decision-row")).toHaveCount(1);
  await expect(detail.getByRole("region", { name: "Ranger ailleurs" })).toContainText("Où le ranger ?");
  await list.locator(".decision-row").first().click();
  await page.keyboard.press("Enter");
  await expect(toast).toContainText("Rangé dans Pro.");
  const devis = await decision("Devis cuisine");
  expect(devis).toMatchObject({
    status: "applied",
    retained: [{ id: "pro" }],
    correctedAt: expect.any(String),
  });
  expect(await subjectsE2E(gm, devis.destination)).toEqual(["Devis cuisine"]);
  expect(await examples()).toMatchObject([{ decisionId: devis.id, labels: ["pro"] }]);

  // Annuler depuis la notification : retour dans la boîte de réception, exemple retiré.
  await toast.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Correction annulée." })).toBeVisible();
  expect(await subjectsE2E(gm, "INBOX")).toEqual(["Devis cuisine"]);
  expect(await examples()).toEqual([]);

  // Touche 1 : la facture va dans « Pro » ; puis la palette la remet dans « Pro > Factures ».
  await list.getByRole("button", { name: "Rangés", exact: true }).click();
  await list.locator(".decision-row", { hasText: "Facture mars" }).click();
  await expect(detail).toContainText("Rangé dans Pro > Factures");
  await page.keyboard.press("1");
  await expect(toast).toContainText("Rangé dans Pro.");
  await expect(detail).toContainText("Corrigé par vous");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Commande" }).fill("ranger dans pro > fact");
  await page.keyboard.press("Enter");
  await expect(toast).toContainText("Rangé dans Pro > Factures.");
  const facture = await decision("Facture mars");
  expect(facture.retained).toEqual([{ id: "pro_factures", path: "Pro > Factures" }]);
  expect(await subjectsE2E(gm, facture.destination)).toEqual(["Facture mars"]);
  expect(await examples()).toMatchObject([{ decisionId: facture.id, labels: ["pro_factures"] }]);
});
