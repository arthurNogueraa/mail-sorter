// Tâches de fond : « Trier maintenant » répond tout de suite, expose sa progression, peut être arrêté, et le
// serveur reste disponible pendant ce temps.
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
  if (HAS_DOCKER) gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
let f: PassageFixture | undefined;
afterEach(() => f?.close());

const account = (i: number) => GREENMAIL_ACCOUNTS[i] as { user: string; password: string };
const emails = (n: number) => Array.from({ length: n }, (_, i) => ({ subject: `Facture ${i + 1}` }));

async function waitFor<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v) || Date.now() > end) return v;
    await Bun.sleep(20);
  }
}

describe.skipIf(!HAS_DOCKER)("tâches de fond", () => {
  test("« Trier maintenant » : 202 immédiat, progression, serveur disponible, résultat final", async () => {
    if (!gm) throw new Error("GreenMail absent");
    const a = account(14);
    f = await setupPassage(gm, a, { delayMs: 150 });
    const { app, mailbox } = f;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(gm, a, "INBOX", emails(6));

    const started = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`, undefined, {
      noWait: true,
    });
    expect(started.status).toBe(202);
    expect(started.json).toMatchObject({ kind: "passage", status: "running", mailboxId: mailbox.id });

    // Pendant le tri, l'API répond, et un second « Trier maintenant » est refusé.
    expect((await app.call("GET", "/api/health")).status).toBe(200);
    expect(
      (await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`, undefined, { noWait: true })).status,
    ).toBe(409);
    const midway = await waitFor(
      () => app.call("GET", `/api/tasks/${started.json.id}`),
      (r) => r.json.progress.done > 0,
    );
    expect(midway.json.progress.total).toBe(6);

    const done = await waitFor(
      () => app.call("GET", `/api/tasks/${started.json.id}`),
      (r) => r.json.status !== "running",
    );
    expect(done.json).toMatchObject({ status: "done", httpStatus: 200, progress: { done: 6, total: 6 } });
    expect(done.json.result).toMatchObject({ examined: 6, decided: 6 });
    expect((await app.call("GET", "/api/tasks")).json[0].id).toBe(started.json.id);
  }, 60_000);

  test("Arrêter un tri : ce qui est fait reste fait, le reste attend le prochain Passage", async () => {
    if (!gm) throw new Error("GreenMail absent");
    const a = account(15);
    f = await setupPassage(gm, a, { delayMs: 150 });
    const { app, mailbox } = f;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(gm, a, "INBOX", emails(8));

    const started = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`, undefined, {
      noWait: true,
    });
    await waitFor(
      () => app.call("GET", `/api/tasks/${started.json.id}`),
      (r) => r.json.progress.done >= 2,
    );
    expect((await app.call("POST", `/api/tasks/${started.json.id}/cancel`)).status).toBe(200);
    const stopped = await waitFor(
      () => app.call("GET", `/api/tasks/${started.json.id}`),
      (r) => r.json.status !== "running",
    );
    expect(stopped.json.status).toBe("cancelled");
    const first = stopped.json.result as { decided: number; remaining: number; cancelled: boolean };
    expect(first.cancelled).toBe(true);
    expect(first.decided).toBeGreaterThanOrEqual(2);
    expect(first.decided + first.remaining).toBe(8);

    // Le Passage suivant reprend là où le tri s'était arrêté.
    const next = await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(next.json.decided).toBe(first.remaining);
  }, 60_000);
});
