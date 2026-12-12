// Modes de tri d'une Boîte : Simulation, Avec validation (propositions), Automatique.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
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
  if (HAS_DOCKER) gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
let f: PassageFixture | undefined;
afterEach(() => f?.close());
const account = (i: number) => GREENMAIL_ACCOUNTS[i] as { user: string; password: string };

describe.skipIf(!HAS_DOCKER)("modes de tri", () => {
  test("choix du mode : simulation par défaut, « review » et « auto », ancien réglage `simulation` accepté", async () => {
    if (!gm) throw new Error("GreenMail absent");
    f = await setupPassage(gm, account(16));
    const { app, mailbox } = f;
    expect(mailbox).toMatchObject({ mode: "simulation", simulation: true });
    const review = await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "review" });
    expect(review.json).toMatchObject({ mode: "review", simulation: true });
    const auto = await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "auto" });
    expect(auto.json).toMatchObject({ mode: "auto", simulation: false });
    const legacy = await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: true });
    expect(legacy.json.mode).toBe("simulation");
    expect((await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "partout" })).status).toBe(400);
  });

  test("Avec validation : la décision est proposée, rien ne bouge ; Automatique : l'email est rangé", async () => {
    if (!gm) throw new Error("GreenMail absent");
    const a = account(17);
    f = await setupPassage(gm, a);
    const { app, mailbox } = f;
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "review" });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(gm, a, "INBOX", [{ subject: "Facture à valider" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    const [proposed] = (await app.call("GET", `/api/decisions?mailboxId=${mailbox.id}`)).json;
    expect(proposed).toMatchObject({ subject: "Facture à valider", status: "proposed" });
    expect(await subjectsIn(gm, a, "INBOX")).toEqual(["Facture à valider"]);

    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "auto" });
    await appendEmails(gm, a, "INBOX", [{ subject: "Facture rangée seule" }]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    expect(await subjectsIn(gm, a, "INBOX")).toEqual(["Facture à valider"]);
  }, 60_000);

  test("file de validation : accepter range, refuser laisse en place (Correction), email déplacé entre-temps signalé", async () => {
    if (!gm) throw new Error("GreenMail absent");
    const a = account(18);
    f = await setupPassage(gm, a);
    const { app, mailbox } = f;
    await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { mode: "review" });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await appendEmails(gm, a, "INBOX", [
      { subject: "Facture à accepter" },
      { subject: "Facture à refuser" },
      { subject: "Facture déplacée à la main" },
    ]);
    await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
    const pending = (await app.call("GET", `/api/decisions?view=pending&mailboxId=${mailbox.id}`)).json as {
      id: number;
      subject: string;
    }[];
    expect(pending.map((d) => d.subject).sort()).toEqual([
      "Facture déplacée à la main",
      "Facture à accepter",
      "Facture à refuser",
    ]);
    expect((await app.call("GET", "/api/dashboard")).json.pending).toBe(3);
    const id = (s: string) => pending.find((d) => d.subject === s)?.id as number;

    // L'utilisateur range lui-même un email avant de valider : rien n'est fait à l'aveugle.
    await withImap(gm, a, async (c) => {
      const lock = await c.getMailboxLock("INBOX");
      try {
        await c.mailboxCreate("Perso").catch(() => {});
        const [uid] = (await c.search({ subject: "Facture déplacée à la main" }, { uid: true })) || [];
        if (uid) await c.messageMove(String(uid), "Perso", { uid: true });
      } finally {
        lock.release();
      }
    });

    const accepted = await app.call("POST", "/api/proposals/accept", {
      ids: [id("Facture à accepter"), id("Facture déplacée à la main")],
    });
    expect(accepted.json).toMatchObject({ applied: 1, movedByUser: 1, stale: 0 });
    const rejected = await app.call("POST", "/api/proposals/reject", { ids: [id("Facture à refuser")] });
    expect(rejected.json).toMatchObject({ rejected: 1, failed: 0 });

    expect(await subjectsIn(gm, a, "INBOX")).toEqual(["Facture à refuser"]);
    const after = (await app.call("GET", `/api/decisions/${id("Facture à refuser")}`)).json;
    expect(after.status).toBe("kept");
    expect(after.correctedAt).not.toBeNull();
    expect((await app.call("GET", "/api/dashboard")).json.pending).toBe(0);
    // Une Proposition déjà traitée n'est pas rejouée.
    expect(
      (await app.call("POST", "/api/proposals/accept", { ids: [id("Facture à accepter")] })).json.stale,
    ).toBe(1);
  }, 60_000);
});
