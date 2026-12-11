import { createServer } from "node:http";
import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import { type GreenMailE2E, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { DECISION_MODELS, prepareMailbox } from "./support/scenario";

test.skip(!HAS_DOCKER, "Docker indisponible : parcours des alertes sauté.");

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

/** Faux récepteur de webhook (node:http) qui garde les corps reçus. */
async function startHook() {
  const received: { type: string; text: string }[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      received.push(JSON.parse(raw));
      res.end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}/hook/jeton-secret`, received, stop: () => server.close() };
}

test("alertes : bandeau et pastille, webhook réglé et testé depuis les Réglages", async ({ page, app }) => {
  if (!gm) throw new Error("GreenMail absent");
  const hook = await startHook();
  try {
    await signUp(page, app);
    const { api, mailbox } = await prepareMailbox(page, app, gm, fake);
    await api("patch", `/api/mailboxes/${mailbox.id}`, { password: "mauvais-mot-de-passe" });
    await api("post", `/api/mailboxes/${mailbox.id}/passages`);

    await page.goto(`${app.baseURL}/#/`);
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Boîte « Perso » en pause");
    await expect(page.getByRole("navigation").getByLabel("1 alerte")).toHaveText("1");

    await page.getByRole("link", { name: "Réglages" }).click();
    await page
      .getByRole("navigation", { name: "Sections des Réglages" })
      .getByRole("link", { name: "Alertes" })
      .click();
    const form = page.getByRole("form", { name: "Alertes" });
    await form.getByLabel("Adresse du webhook").fill(hook.url);
    await form.getByRole("button", { name: "Enregistrer les alertes" }).click();
    await expect(form).toContainText(`http://127.0.0.1`);
    await expect(form).not.toContainText("jeton-secret");
    await form.getByRole("button", { name: "Tester le webhook" }).click();
    await expect(page.getByRole("status")).toContainText("le webhook a répondu 200");
    expect(hook.received.map((r) => r.type)).toContain("test");

    // Le tick suivant envoie l'alerte en cours (au plus une fois par heure).
    await expect
      .poll(() => hook.received.filter((r) => r.type === "alert").length, { timeout: 30_000 })
      .toBe(1);
    expect(hook.received.find((r) => r.type === "alert")?.text).toContain("Perso");
  } finally {
    hook.stop();
  }
});
