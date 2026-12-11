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

describe.skipIf(!HAS_DOCKER)("Actions réelles (GreenMail)", () => {
  test("hors simulation : dossier créé à la demande (idempotent), emails déplacés, décision « appliquée »", async () => {
    const a = account(6);
    fx = await setupPassage(server(), a);
    const { app, mailbox } = fx;
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [{ subject: "Facture 1", messageId: "f1@edf.fr" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    await appendEmails(server(), a, "INBOX", [{ subject: "Facture 2", messageId: "f2@edf.fr" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);

    const dest = imapPath(["Pro", "Factures", "edf.fr"], await delimiterOf(server(), a));
    expect(await subjectsIn(server(), a, dest)).toEqual(["Facture 1", "Facture 2"]);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual([]);
    const [last] = (await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`)).json;
    expect(last).toMatchObject({ status: "applied", destination: dest });
  }, 60_000);

  test("« rester en place » : l'email ne bouge pas, décision « laissée en place »", async () => {
    const a = account(7);
    fx = await setupPassage(server(), a, { reply: decisionReply({ important: 0.95, pro_factures: 0.9 }) });
    const { app, mailbox } = fx;
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [{ subject: "Urgent", messageId: "u@x.fr" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["Urgent"]);
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`)).json[0].status).toBe("kept");
  }, 60_000);

  test("sortie de simulation : décisions encore valables listées ; on applique une sélection ; déplacé à la main = ignoré", async () => {
    const a = account(8);
    fx = await setupPassage(server(), a);
    const { app, mailbox } = fx;
    await withImap(server(), a, (c) => c.mailboxCreate("Perso"));
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [
      { subject: "A", messageId: "a@edf.fr" },
      { subject: "B", messageId: "b@edf.fr" },
      { subject: "C", messageId: "c@edf.fr" },
    ]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    // L'utilisateur range « C » lui-même avant de quitter la simulation.
    await withImap(server(), a, async (c) => {
      const lock = await c.getMailboxLock("INBOX");
      try {
        const uids = await c.search({ subject: "C" }, { uid: true });
        if (uids) await c.messageMove(uids, "Perso", { uid: true });
      } finally {
        lock.release();
      }
    });

    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
    const pending = await app.call("GET", `/api/mailboxes/${mailbox.id}/simulated`);
    expect(pending.status).toBe(200);
    const byS = Object.fromEntries(
      pending.json.map((d: { subject: string; stillValid: boolean; id: number }) => [d.subject, d]),
    );
    expect([byS.A.stillValid, byS.B.stillValid, byS.C.stillValid]).toEqual([true, true, false]);

    const applied = await app.call("POST", `/api/mailboxes/${mailbox.id}/apply-simulated`, {
      ids: [byS.A.id, byS.C.id],
    });
    expect(applied.json).toMatchObject({ applied: 1, movedByUser: 1 });
    const dest = imapPath(["Pro", "Factures", "edf.fr"], await delimiterOf(server(), a));
    expect(await subjectsIn(server(), a, dest)).toEqual(["A"]);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["B"]);
    const journal = (await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`)).json as {
      subject: string;
      status: string;
    }[];
    expect(Object.fromEntries(journal.map((d) => [d.subject, d.status]))).toEqual({
      A: "applied",
      B: "simulated",
      C: "moved_by_user",
    });

    const rest = await app.call("POST", `/api/mailboxes/${mailbox.id}/apply-simulated`, {});
    expect(rest.json).toMatchObject({ applied: 1 });
    expect(await subjectsIn(server(), a, "INBOX")).toEqual([]);
  }, 60_000);

  test("une nouvelle Version de Profil ne change pas l'Action d'une décision déjà prise", async () => {
    const a = account(9);
    fx = await setupPassage(server(), a);
    const { app, mailbox, profile, content } = fx;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [{ subject: "V1", messageId: "v1@edf.fr" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);

    const v2 = {
      ...content,
      categories: content.categories.map((c) =>
        c.id === "pro_factures" ? { ...c, target: { kind: "template", template: "Archives/{domaine}" } } : c,
      ),
    };
    expect(
      (await app.call("PUT", `/api/profiles/${profile.id}`, { name: "Perso", content: v2 })).json.version
        .number,
    ).toBe(2);
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/apply-simulated`, {});
    const delimiter = await delimiterOf(server(), a);
    expect(await subjectsIn(server(), a, imapPath(["Pro", "Factures", "edf.fr"], delimiter))).toEqual(["V1"]);
    expect(await subjectsIn(server(), a, imapPath(["Archives", "edf.fr"], delimiter))).toEqual([]);
  }, 60_000);
});
