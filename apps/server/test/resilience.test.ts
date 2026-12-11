import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
  subjectsIn,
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
const INVALID = "Je pense que c'est une facture.";

describe.skipIf(!HAS_DOCKER)("résistance aux pannes (GreenMail + faux LLM)", () => {
  test("erreur définitive : réessayé aux 3 Passages suivants, puis abandonné et listé ; relance manuelle", async () => {
    const a = account(1);
    fx = await setupPassage(server(), a, { reply: INVALID });
    const { app, mailbox, fake } = fx;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [{ subject: "Têtu", messageId: "tetu@x.fr" }]);

    const summaries = [];
    for (let i = 0; i < 5; i++)
      summaries.push((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).json);
    expect(summaries.map((s) => s.failed)).toEqual([1, 1, 1, 1, 0]);
    expect(summaries[3].abandoned).toBe(1);

    const failed = await app.call("GET", "/api/failed-emails");
    expect(failed.json).toMatchObject([
      {
        mailbox: { id: mailbox.id },
        subject: "Têtu",
        status: "abandoned",
        attempts: 4,
        error: expect.stringContaining("non conforme"),
      },
    ]);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["Têtu"]);

    fake.set({ reply: decisionReply({ pro: 0.7, pro_factures: 0.92 }) });
    const retried = await app.call("POST", "/api/failed-emails/retry", {
      mailboxId: mailbox.id,
      emailKey: failed.json[0].emailKey,
    });
    expect(retried.status).toBe(200);
    expect(retried.json).toMatchObject({ decided: 1 });
    expect((await app.call("GET", "/api/failed-emails")).json).toEqual([]);
  }, 90_000);

  test("surcharge du Fournisseur (503) : email non consommé, attente croissante, pause et alerte après 5 échecs", async () => {
    const a = account(2);
    fx = await setupPassage(server(), a);
    const { app, mailbox, fake } = fx;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(server(), a, "INBOX", [{ subject: "Patient", messageId: "patient@x.fr" }]);
    fake.set({ status: 503 });

    const first = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(first.json).toMatchObject({ decided: 0, failed: 0, deferred: true });
    let m = (await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json;
    expect(m.backoff).toMatchObject({ failures: 1, until: "2026-12-11T10:00:30.000Z" });
    expect(m.state).toEqual({ status: "active" });

    for (let i = 0; i < 4; i++) await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    m = (await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json;
    expect(m.state.status).toBe("paused");
    expect(m.state.reason).toContain("5 échecs");
    expect((await app.call("GET", "/api/dashboard")).json.mailboxes[0].alerts.join(" ")).toContain(
      "5 échecs",
    );
    expect((await app.call("GET", "/api/failed-emails")).json).toEqual([]);

    fake.set({ reply: decisionReply({ pro: 0.7, pro_factures: 0.92 }) });
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(409);
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/resume`)).json.state).toEqual({
      status: "active",
    });
    const ok = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(ok.json).toMatchObject({ decided: 1 });
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json.backoff).toEqual({
      failures: 0,
      until: null,
    });
  }, 90_000);

  test("identifiants refusés : Boîte en pause jusqu'à la correction du mot de passe", async () => {
    const a = account(3);
    fx = await setupPassage(server(), a);
    const { app, mailbox } = fx;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { password: "mauvais" });
    const refused = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(refused.status).toBe(502);
    const m = (await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json;
    expect(m.state).toEqual({ status: "paused", reason: "Identifiants refusés par le serveur IMAP." });

    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { password: a.password });
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json.state).toEqual({ status: "active" });
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(200);
  }, 90_000);
});
