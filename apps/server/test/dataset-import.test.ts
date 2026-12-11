import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
} from "./support/greenmail";
import { decisionReply, type PassageFixture, setupPassage } from "./support/passage-setup";

let gm: GreenMail | null = null;
beforeAll(async () => {
  gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
function server(): GreenMail {
  if (!gm) throw new Error("GreenMail n'a pas démarré");
  return gm;
}
let fx: PassageFixture | undefined;
afterEach(() => fx?.close());
const account = (i: number) => GREENMAIL_ACCOUNTS[i] as { user: string; password: string };
const oct = (d: number) => new Date(`2026-10-${String(d).padStart(2, "0")}T10:00:00Z`);

async function withDataset(i: number) {
  fx = await setupPassage(server(), account(i));
  const { json: dataset } = await fx.app.call("POST", "/api/datasets", {
    name: "Jeu",
    profileId: fx.profile.id,
  });
  return { f: fx, dataset };
}
const subjects = async (f: PassageFixture, id: number) =>
  ((await f.app.call("GET", `/api/datasets/${id}/rows`)).json.rows as { subject: string }[])
    .map((r) => r.subject)
    .sort();

describe.skipIf(!HAS_DOCKER)("import dans un Jeu de données depuis IMAP (GreenMail)", () => {
  test("depuis une Boîte : dossier, période et plafond par expéditeur", async () => {
    const { f, dataset } = await withDataset(1);
    await appendEmails(server(), account(1), "INBOX", [
      { subject: "EDF 1", from: "factures@edf.fr", messageId: "e1@x", receivedAt: oct(1) },
      { subject: "EDF 2", from: "factures@edf.fr", messageId: "e2@x", receivedAt: oct(2) },
      { subject: "EDF 3", from: "factures@edf.fr", messageId: "e3@x", receivedAt: oct(3) },
      { subject: "Le Monde", from: "news@lemonde.fr", messageId: "m1@x", receivedAt: oct(4) },
      {
        subject: "EDF ancien",
        from: "factures@edf.fr",
        messageId: "e0@x",
        receivedAt: new Date("2025-01-01T10:00:00Z"),
      },
    ]);
    const r = await f.app.call("POST", `/api/datasets/${dataset.id}/import/mailbox`, {
      mailboxId: f.mailbox.id,
      folder: "INBOX",
      since: "2026-09-01",
      perSenderCap: 2,
      limit: 100,
    });
    expect(r.json).toEqual({ added: 3, duplicates: 0, missing: 0 });
    // Les plus récents d'abord : les deux derniers d'EDF sont gardés.
    expect(await subjects(f, dataset.id)).toEqual(["EDF 2", "EDF 3", "Le Monde"]);
  }, 90_000);

  test("par une recherche dans une Boîte (sujet ou expéditeur)", async () => {
    const { f, dataset } = await withDataset(2);
    await appendEmails(server(), account(2), "INBOX", [
      { subject: "Devis cuisine", messageId: "d1@x" },
      { subject: "Facture", messageId: "f1@x" },
    ]);
    const r = await f.app.call("POST", `/api/datasets/${dataset.id}/import/search`, {
      mailboxId: f.mailbox.id,
      folder: "INBOX",
      query: "Devis",
    });
    expect(r.json).toMatchObject({ added: 1 });
    expect(await subjects(f, dataset.id)).toEqual(["Devis cuisine"]);
  }, 90_000);

  test("depuis le journal : suggestion du modèle, et après une Annulation, les bonnes Catégories", async () => {
    const { f, dataset } = await withDataset(3);
    const { app, mailbox, fake } = f;
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), account(3), "INBOX", [{ subject: "Mal rangé", messageId: "mr@x" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    fake.set({ reply: decisionReply({ newsletters: 0.9 }) });
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: true });
    await appendEmails(server(), account(3), "INBOX", [{ subject: "Simulé", messageId: "si@x" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    const decisions = (await app.call("GET", "/api/decisions")).json as { id: number; subject: string }[];
    const wrong = decisions.find((d) => d.subject === "Mal rangé") as { id: number };
    const simulated = decisions.find((d) => d.subject === "Simulé") as { id: number };
    expect((await app.call("POST", `/api/decisions/${wrong.id}/undo`)).status).toBe(200);

    const r = await app.call("POST", `/api/datasets/${dataset.id}/import/decisions`, {
      items: [{ decisionId: wrong.id, labels: ["newsletters"] }, { decisionId: simulated.id }],
    });
    expect(r.json).toEqual({ added: 2, duplicates: 0, missing: 0 });
    const rows = (await app.call("GET", `/api/datasets/${dataset.id}/rows`)).json.rows as {
      subject: string;
      labels: string[] | null;
      suggestion: { labels: string[] } | null;
      source: string;
    }[];
    expect(rows.find((x) => x.subject === "Mal rangé")).toMatchObject({
      labels: ["newsletters"],
      source: "journal",
    });
    expect(rows.find((x) => x.subject === "Simulé")).toMatchObject({
      labels: null,
      suggestion: { labels: ["newsletters"] },
    });
  }, 90_000);
});
