import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours « À surveiller » sauté.");

let gm: GreenMailE2E | null = null;
let fake: FakeLlmE2E;
test.beforeAll(async () => {
  gm = await startGreenMail([]);
});
test.afterAll(() => gm?.stop());
test.beforeEach(async () => {
  fake = await startFakeLlm({ apiKey: "sk-or", reply: "réponse non structurée", models: DECISION_MODELS });
});
test.afterEach(() => fake.stop());

test("À surveiller : email abandonné relancé, Boîte en pause reprise", async ({ page, app }) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox } = await prepareMailbox(page, app, gm, fake);
  await appendE2E(gm, "INBOX", ["Facture têtue"]);
  for (let i = 0; i < 4; i++) await api("post", `/api/mailboxes/${mailbox.id}/passages`);

  await page.getByRole("link", { name: "À surveiller" }).click();
  const failed = page.getByRole("region", { name: "Emails en échec" });
  const row = failed.getByRole("listitem").filter({ hasText: "Facture têtue" });
  await expect(row).toContainText("abandonné");
  await expect(row).toContainText("4 essais");

  fake.setReply(JSON.stringify({ scores: { pro: 0.6, pro_factures: 0.95 }, justification: "Facture." }));
  await row.getByRole("button", { name: "Relancer" }).click();
  await expect(failed).toContainText("Aucun email en échec");

  // Identifiants refusés : la Boîte se met en pause, on la reprend depuis l'écran.
  await api("patch", `/api/mailboxes/${mailbox.id}`, { password: "mauvais-mot-de-passe" });
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);
  await page.reload();
  const paused = page.getByRole("region", { name: "Boîtes en pause" });
  await expect(paused).toContainText("Perso");
  await expect(paused).toContainText("Identifiants refusés");
  await paused.getByRole("button", { name: "Reprendre Perso" }).click();
  await expect(paused).toContainText("Aucune Boîte en pause");
});
