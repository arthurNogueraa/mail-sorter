import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";
import {
  appendE2E,
  GM_USER,
  type GreenMailE2E,
  HAS_DOCKER,
  startGreenMail,
  subjectsE2E,
} from "./support/greenmail";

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
    models: [
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
});
test.afterEach(() => fake.stop());

test("sortie du Mode simulation : l'UI propose les décisions encore valables, on en applique une partie", async ({
  page,
  app,
}) => {
  if (!gm) throw new Error("GreenMail absent");
  await signUp(page, app);
  const api = (method: "post" | "patch", path: string, data?: unknown) =>
    page.request[method](`${app.baseURL}${path}`, data ? { data } : undefined).then((r) => r.json());

  const provider = await api("post", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-or-test",
  });
  const profile = await api("post", "/api/profiles", {
    name: "Tri",
    content: {
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
      fallback: null,
      temperature: 0,
      input: {
        sender: true,
        recipients: true,
        subject: true,
        date: true,
        body: true,
        attachments: false,
        listHeaders: false,
        bodyMaxChars: 2000,
      },
      instructions: "",
      masking: false,
      threshold: 0.6,
      strategy: { defaultTemplate: "{categorie}/{domaine}", fallbackFolder: null, domainAliases: {} },
      categories: [
        { id: "pro", name: "Pro", description: "Travail.", parentId: null },
        { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      ],
    },
  });
  const settings = {
    host: gm.host,
    port: gm.imapsPort,
    security: "tls",
    username: GM_USER.user,
    password: GM_USER.password,
  };
  const probe = await api("post", "/api/mailboxes/test", settings);
  const mailbox = await api("post", "/api/mailboxes", {
    ...settings,
    name: "Perso",
    pinnedFingerprint: probe.fingerprint,
  });
  await api("patch", `/api/mailboxes/${mailbox.id}`, { profileId: profile.id });
  await api("post", `/api/mailboxes/${mailbox.id}/activate`);
  await appendE2E(gm, "INBOX", ["Facture janvier", "Facture février"]);
  await api("post", `/api/mailboxes/${mailbox.id}/passages`);

  await page.goto(`${app.baseURL}/#/boites`);
  const card = page.getByRole("region", { name: "Perso" });
  const simulation = card.getByRole("checkbox", { name: "Mode simulation" });
  await expect(simulation).toBeChecked();
  await simulation.uncheck();

  const proposal = page.getByRole("region", { name: "Décisions simulées à appliquer" });
  await expect(proposal.getByRole("checkbox")).toHaveCount(2);
  await expect(proposal.getByRole("checkbox", { name: "Appliquer « Facture janvier »" })).toBeChecked();
  await proposal.getByRole("checkbox", { name: "Appliquer « Facture février »" }).uncheck();
  await proposal.getByRole("button", { name: "Appliquer la sélection" }).click();

  await expect(card.getByRole("status")).toContainText("1 email rangé");
  await expect(simulation).not.toBeChecked();
  expect(await subjectsE2E(gm, "INBOX")).toEqual(["Facture février"]);
});
