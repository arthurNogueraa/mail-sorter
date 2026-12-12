// Modes de tri d'une Boîte : Simulation, Avec validation (propositions), Automatique.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
  subjectsIn,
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
});
