import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail, subjectsE2E } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours de validation sauté.");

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

test("Avec validation : compteur, accepter au clavier, refuser, tout accepter", async ({ page, app }) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox } = await prepareMailbox(page, app, gm, fake);
  await api("patch", `/api/mailboxes/${mailbox.id}`, { mode: "review" });
  await appendE2E(gm, "INBOX", ["Facture A", "Facture B", "Facture C"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);
  // Rien n'a bougé : tout attend l'accord.
  expect((await subjectsE2E(gm, "INBOX")).sort()).toEqual(["Facture A", "Facture B", "Facture C"]);

  await page.goto(`${app.baseURL}/#/`);
  await page.reload();
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("img", { name: "3 à valider" })).toBeVisible();
  const list = page.getByRole("region", { name: "Emails triés" });
  await list.getByRole("button", { name: /^À valider/ }).click();
  await expect(list.getByRole("group", { name: "Valider en lot" })).toContainText("3 déplacements attendent");

  // Accepter au clavier la Proposition choisie.
  const panel = page.getByRole("complementary", { name: "Détail de la décision" });
  await expect(panel.getByRole("region", { name: "Valider la proposition" })).toBeVisible();
  if (process.env.CAPTURES) await page.screenshot({ path: `${process.env.CAPTURES}/10-a-valider.png` });
  const first = await panel.getByRole("heading", { level: 2 }).textContent();
  await page.keyboard.press("a");
  await expect(page.getByText("1 email rangé.")).toBeVisible();

  // Refuser la suivante : elle reste dans la boîte.
  const second = await panel.getByRole("heading", { level: 2 }).textContent();
  expect(second).not.toBe(first);
  await panel.getByRole("button", { name: /Refuser/ }).click();
  await expect(page.getByText(/1 proposition refusée/)).toBeVisible();

  await list.getByRole("button", { name: "Tout accepter" }).click();
  await expect(list.getByText("Aucun email dans cette vue.")).toBeVisible();
  await expect(nav.getByRole("img", { name: /à valider/ })).toBeHidden();
  expect(await subjectsE2E(gm, "INBOX")).toEqual([second]);
});
