import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
  withImap,
} from "./support/greenmail";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let gm: GreenMail | null = null;
beforeAll(async () => {
  gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
function server(): GreenMail {
  if (!gm) throw new Error("GreenMail n'a pas démarré");
  return gm;
}

let app: ReturnType<typeof startTestApp> | undefined;
let fake: FakeLlm | undefined;
afterEach(() => {
  app?.close();
  fake?.stop();
});

const DECISION = JSON.stringify({
  scores: { pro: 0.7, pro_factures: 0.92, newsletters: 0.05 },
  justification: "Facture EDF.",
});

/** Application connectée, Fournisseur (faux LLM), Profil et Boîte GreenMail reliée au Profil. */
async function setup(account: { user: string; password: string }, reply = DECISION, watched = ["INBOX"]) {
  fake = startFakeLlm({
    apiKey: "k",
    reply,
    models: [
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
  app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "k",
  });
  const { json: profile } = await app.call("POST", "/api/profiles", {
    name: "Perso",
    content: {
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
      fallback: null,
      temperature: 0,
      input: DEFAULT_INPUT_SETTINGS,
      instructions: "",
      masking: false,
      threshold: 0.6,
      strategy: DEFAULT_STRATEGY,
      categories: [
        { id: "pro", name: "Pro", description: "Travail.", parentId: null },
        { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
        { id: "newsletters", name: "Newsletters", description: "Lettres d'information.", parentId: null },
      ],
    },
  });
  const settings = {
    host: server().host,
    port: server().imapsPort,
    security: "tls",
    username: account.user,
    password: account.password,
  };
  const probe = await app.call("POST", "/api/mailboxes/test", settings);
  const { json: mailbox } = await app.call("POST", "/api/mailboxes", {
    ...settings,
    name: account.user,
    pinnedFingerprint: probe.json.fingerprint,
    watchedFolders: watched,
  });
  await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: profile.id });
  return { app, mailbox };
}

describe.skipIf(!HAS_DOCKER)("Passage en Mode simulation (GreenMail + faux LLM)", () => {
  test("seuls les emails arrivés après l'activation sont classés ; tout est journalisé ; rien ne bouge", async () => {
    const account = GREENMAIL_ACCOUNTS[0] as { user: string; password: string };
    const { app, mailbox } = await setup(account);
    await appendEmails(server(), account, "INBOX", [{ subject: "Ancien email", messageId: "ancien@edf.fr" }]);

    const activated = await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    expect(activated.status).toBe(200);
    expect(activated.json.simulation).toBe(true);

    await appendEmails(server(), account, "INBOX", [
      { subject: "Facture de décembre", messageId: "f1@edf.fr" },
      { subject: "Facture de janvier", messageId: "f2@edf.fr" },
    ]);
    const passage = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(passage.status).toBe(200);
    expect(passage.json).toMatchObject({ examined: 2, decided: 2, skipped: 0, failed: 0, remaining: 0 });

    const journal = await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`);
    expect(journal.json.map((d: { subject: string }) => d.subject)).toEqual([
      "Facture de janvier",
      "Facture de décembre",
    ]);
    expect(journal.json[0]).toMatchObject({
      status: "simulated",
      folder: "INBOX",
      from: "EDF <factures@edf.fr>",
      retained: [{ id: "pro_factures", path: "Pro > Factures" }],
      justification: "Facture EDF.",
      action: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
      profileVersion: 1,
      model: "openai/gpt-4.1-mini",
    });
    expect(journal.json[0].scores.pro_factures).toBe(0.92);
    expect(journal.json[0].durationMs).toBeGreaterThanOrEqual(0);

    const inbox = await withImap(server(), account, async (c) => {
      const st = await c.status("INBOX", { messages: true });
      return st ? st.messages : -1;
    });
    expect(inbox).toBe(3);
  }, 60_000);

  test("plafond par Passage respecté, le reste attend ; un email n'est jamais retraité, même présent dans deux dossiers", async () => {
    const account = GREENMAIL_ACCOUNTS[1] as { user: string; password: string };
    await withImap(server(), account, (c) => c.mailboxCreate("Archives"));
    const { app, mailbox } = await setup(account, DECISION, ["INBOX", "Archives"]);
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { passageLimit: 2 });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);

    await appendEmails(server(), account, "INBOX", [
      { subject: "A", messageId: "a@x.fr" },
      { subject: "B", messageId: "b@x.fr" },
      { subject: "C", messageId: "c@x.fr" },
    ]);
    await appendEmails(server(), account, "Archives", [{ subject: "A (copie)", messageId: "a@x.fr" }]);

    const first = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(first.json).toMatchObject({ decided: 2, remaining: 2 });
    const second = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(second.json).toMatchObject({ decided: 1, skipped: 1, remaining: 0 });
    const third = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(third.json).toMatchObject({ examined: 0, decided: 0 });

    const journal = await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`);
    expect(journal.json.map((d: { subject: string }) => d.subject).sort()).toEqual(["A", "B", "C"]);
  }, 60_000);

  test("réponse invalide du modèle : décision journalisée « en échec » avec l'erreur", async () => {
    const account = GREENMAIL_ACCOUNTS[2] as { user: string; password: string };
    const { app, mailbox } = await setup(account, "Je pense que c'est une facture.");
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), account, "INBOX", [{ subject: "Facture", messageId: "x@edf.fr" }]);
    const passage = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(passage.json).toMatchObject({ decided: 0, failed: 1 });
    const [entry] = (await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`)).json;
    expect(entry).toMatchObject({ status: "failed", subject: "Facture" });
    expect(entry.error).toContain("non conforme");
  }, 60_000);

  test("UIDVALIDITY changée : nouveau point de départ, événement journalisé, rien de retraité", async () => {
    const account = GREENMAIL_ACCOUNTS[3] as { user: string; password: string };
    await withImap(server(), account, (c) => c.mailboxCreate("Suivi"));
    const { app, mailbox } = await setup(account, DECISION, ["Suivi"]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), account, "Suivi", [{ subject: "Un", messageId: "un@x.fr" }]);
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).json.decided).toBe(1);

    // Un dossier recréé sous le même nom a une nouvelle UIDVALIDITY (GreenMail ferme la connexion si on
    // supprime un dossier non vide : on renomme l'ancien à la place).
    await withImap(server(), account, (c) => c.mailboxRename("Suivi", "Suivi-ancien"));
    await withImap(server(), account, (c) => c.mailboxCreate("Suivi"));
    await appendEmails(server(), account, "Suivi", [{ subject: "Un (re)", messageId: "un@x.fr" }]);
    const after = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(after.json).toMatchObject({ decided: 0, uidValidityResets: ["Suivi"] });
  }, 60_000);

  test("refuse un Passage sans Profil actif ou sans activation", async () => {
    const account = GREENMAIL_ACCOUNTS[4] as { user: string; password: string };
    const { app, mailbox } = await setup(account);
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(409);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: null });
    const res = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(res.status).toBe(409);
    expect(res.json.error).toContain("Profil");
  }, 60_000);
});
