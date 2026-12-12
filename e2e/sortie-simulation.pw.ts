import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { appendE2E, type GreenMailE2E, HAS_DOCKER, startGreenMail, subjectsE2E } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours de sortie de simulation sauté.");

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

test("sortie du Mode simulation : l'UI propose les décisions encore valables, on en applique une partie", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const { api, mailbox } = await prepareMailbox(page, app, gm, fake);
  await appendE2E(gm, "INBOX", ["Facture janvier", "Facture février"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);

  await page.goto(`${app.baseURL}/#/boites`);
  const card = page.getByRole("region", { name: "Perso" });
  const modes = card.getByRole("group", { name: "Mode de tri" });
  await expect(modes.getByRole("button", { name: "Simulation" })).toHaveAttribute("aria-pressed", "true");
  await modes.getByRole("button", { name: "Automatique" }).click();

  const proposal = page.getByRole("region", { name: "Décisions simulées à appliquer" });
  await expect(proposal.getByRole("checkbox")).toHaveCount(2);
  await expect(proposal.getByRole("checkbox", { name: "Appliquer « Facture janvier »" })).toBeChecked();
  await proposal.getByRole("checkbox", { name: "Appliquer « Facture février »" }).uncheck();
  await proposal.getByRole("button", { name: "Appliquer la sélection" }).click();

  await expect(card.getByRole("status")).toContainText("1 email rangé");
  await expect(modes.getByRole("button", { name: "Automatique" })).toHaveAttribute("aria-pressed", "true");
  await expect(card.getByText("Tri automatique")).toBeVisible();
  expect(await subjectsE2E(gm, "INBOX")).toEqual(["Facture février"]);
});
