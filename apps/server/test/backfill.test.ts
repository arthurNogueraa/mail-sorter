import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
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
const SEC = 1000;

/** Historique : 1 email trop ancien, 3 dans la période ; puis activation et 1 email nouveau. */
async function withHistory(i: number) {
  const a = account(i);
  fx = await setupPassage(server(), a);
  await appendEmails(server(), a, "INBOX", [
    { subject: "Trop vieux", messageId: `vieux-${i}@x.fr`, receivedAt: new Date("2025-03-01T10:00:00Z") },
    { subject: "Ancien 1", messageId: `a1-${i}@x.fr`, receivedAt: new Date("2026-10-01T10:00:00Z") },
    { subject: "Ancien 2", messageId: `a2-${i}@x.fr`, receivedAt: new Date("2026-10-02T10:00:00Z") },
    { subject: "Ancien 3", messageId: `a3-${i}@x.fr`, receivedAt: new Date("2026-10-03T10:00:00Z") },
  ]);
  await fx.app.call("POST", `/api/mailboxes/${fx.mailbox.id}/activate`);
  await appendEmails(server(), a, "INBOX", [{ subject: "Nouveau", messageId: `n-${i}@x.fr` }]);
  return fx;
}

/** Un tick du planificateur, puis attente de la fin des tâches lancées. */
async function tick(f: PassageFixture) {
  f.app.scheduler().tick();
  await f.app.scheduler().idle();
}

describe.skipIf(!HAS_DOCKER)("Rattrapage de l'historique (GreenMail + faux LLM)", () => {
  test("estimation, lots avec pause, seuls les emails antérieurs à l'activation, fin", async () => {
    const f = await withHistory(4);
    const { app, mailbox } = f;
    const est = await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill/estimate`, {
      since: "2026-09-01",
    });
    expect(est.status).toBe(200);
    expect(est.json).toMatchObject({ count: 3, simulation: true });
    expect(est.json.estimatedTokens).toBeGreaterThan(0);

    const created = await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill`, {
      since: "2026-09-01",
      batchSize: 2,
    });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      status: "running",
      total: 3,
      position: 0,
      batchSize: 2,
      pauseSeconds: 30,
    });
    expect(
      (await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill`, { since: "2026-09-01" })).status,
    ).toBe(409);

    await tick(f);
    let b = (await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json;
    expect(b).toMatchObject({ position: 2, decided: 2, status: "running" });
    await tick(f);
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json.position).toBe(2);

    app.advanceClock(31 * SEC);
    await tick(f);
    b = (await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json;
    expect(b).toMatchObject({ position: 3, decided: 3, status: "done" });
    const subjects = (await app.call("GET", `/api/mailboxes/${mailbox.id}/decisions`)).json.map(
      (d: { subject: string }) => d.subject,
    );
    expect(subjects.sort()).toEqual(["Ancien 1", "Ancien 2", "Ancien 3"]);
  }, 90_000);

  test("reprise après arrêt : la progression est persistée", async () => {
    const f = await withHistory(5);
    const { app, mailbox } = f;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill`, { since: "2026-09-01", batchSize: 1 });
    await tick(f);
    app.restart();
    app.scheduler().start();
    app.advanceClock(31 * SEC);
    await tick(f);
    const b = (await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json;
    expect(b).toMatchObject({ position: 2, decided: 2, status: "running" });
  }, 90_000);

  test("pause, reprise et annulation", async () => {
    const f = await withHistory(6);
    const { app, mailbox } = f;
    const { json: created } = await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill`, {
      since: "2026-09-01",
      batchSize: 1,
    });
    expect((await app.call("POST", `/api/backfills/${created.id}/pause`)).json.status).toBe("paused");
    await tick(f);
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json.position).toBe(0);
    expect((await app.call("POST", `/api/backfills/${created.id}/resume`)).json.status).toBe("running");
    await tick(f);
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json.position).toBe(1);
    expect((await app.call("POST", `/api/backfills/${created.id}/cancel`)).json.status).toBe("cancelled");
    app.advanceClock(31 * SEC);
    await tick(f);
    expect((await app.call("GET", `/api/mailboxes/${mailbox.id}/backfill`)).json).toMatchObject({
      position: 1,
      status: "cancelled",
    });
    // Un Rattrapage terminé ou annulé ne bloque pas le suivant.
    expect(
      (await app.call("POST", `/api/mailboxes/${mailbox.id}/backfill`, { since: "2026-09-01" })).status,
    ).toBe(201);
  }, 90_000);
});
