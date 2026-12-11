import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { imapPath } from "@mail-sorter/core";
import {
  appendEmails,
  delimiterOf,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
  subjectsIn,
  withImap,
} from "./support/greenmail";
import { type PassageFixture, setupPassage } from "./support/passage-setup";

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

async function appliedDecision(a: { user: string; password: string }, subject: string) {
  fx = await setupPassage(server(), a);
  const { app, mailbox } = fx;
  await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
  await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
  await appendEmails(server(), a, "INBOX", [{ subject, messageId: `${subject}@edf.fr` }]);
  await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
  const [decision] = (await app.call("GET", `/api/decisions?mailboxId=${mailbox.id}`)).json;
  return { app, mailbox, decision };
}

describe.skipIf(!HAS_DOCKER)("Annulation d'une Action (GreenMail)", () => {
  test("le message envoyé au modèle est conservé avec la décision", async () => {
    const { app, decision } = await appliedDecision(account(10), "Message");
    const detail = await app.call("GET", `/api/decisions/${decision.id}`);
    expect(detail.json.prompt.user).toContain("Sujet : Message");
    expect(detail.json.prompt.system).toContain("Pro > Factures");
  }, 60_000);

  test("annuler remet l'email dans son dossier d'origine, statut « annulé », jamais retraité ensuite", async () => {
    const a = account(11);
    const { app, mailbox, decision } = await appliedDecision(a, "Annulable");
    expect(decision.status).toBe("applied");

    const undo = await app.call("POST", `/api/decisions/${decision.id}/undo`);
    expect(undo.status).toBe(200);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["Annulable"]);
    const dest = imapPath(["Pro", "Factures", "edf.fr"], await delimiterOf(server(), a));
    expect(await subjectsIn(server(), a, dest)).toEqual([]);
    expect((await app.call("GET", `/api/decisions/${decision.id}`)).json).toMatchObject({ status: "undone" });

    const again = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(again.json).toMatchObject({ decided: 0, skipped: 1 });
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["Annulable"]);
    expect((await app.call("POST", `/api/decisions/${decision.id}/undo`)).status).toBe(409);
  }, 60_000);

  test("refusée si l'email n'est plus dans le dossier de destination", async () => {
    const a = account(0);
    const { app, decision } = await appliedDecision(a, "Rerangé");
    const dest = imapPath(["Pro", "Factures", "edf.fr"], await delimiterOf(server(), a));
    await withImap(server(), a, async (c) => {
      await c.mailboxCreate("Perso");
      const lock = await c.getMailboxLock(dest);
      try {
        await c.messageMove("1:*", "Perso");
      } finally {
        lock.release();
      }
    });
    const undo = await app.call("POST", `/api/decisions/${decision.id}/undo`);
    expect(undo.status).toBe(409);
    expect(undo.json.error).toContain("n'est plus");
  }, 60_000);
});
