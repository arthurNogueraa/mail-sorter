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
  gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
function server(): GreenMail {
  if (!gm) throw new Error("GreenMail n'a pas démarré");
  return gm;
}
let fx: PassageFixture | undefined;
afterEach(() => fx?.close());

describe.skipIf(!HAS_DOCKER)("Aperçu du tri (GreenMail)", () => {
  test("classe les derniers emails sans rien déplacer ni rien inscrire dans l'Activité", async () => {
    const a = GREENMAIL_ACCOUNTS[12] as { user: string; password: string };
    fx = await setupPassage(server(), a);
    const { app, mailbox } = fx;
    await appendEmails(server(), a, "INBOX", [
      { subject: "Ancienne", messageId: "ancienne@edf.fr" },
      { subject: "Récente", messageId: "recente@edf.fr" },
      { subject: "Dernière", messageId: "derniere@edf.fr" },
    ]);
    const profileId = (await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json.profile.id;

    const r = await app.call("POST", `/api/mailboxes/${mailbox.id}/preview`, { profileId, limit: 2 });
    expect(r.status).toBe(200);
    expect(r.json.items.map((i: { subject: string }) => i.subject)).toEqual(["Dernière", "Récente"]);
    expect(r.json.items[0]).toMatchObject({
      categories: ["Pro > Factures"],
      action: { kind: "move", folder: ["Pro", "Factures", "edf.fr"] },
      justification: expect.any(String),
    });
    expect((await subjectsIn(server(), a, "INBOX")).sort()).toEqual(["Ancienne", "Dernière", "Récente"]);
    expect((await app.call("GET", "/api/decisions")).json).toEqual([]);

    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/preview`, { profileId: 999 })).status).toBe(
      404,
    );
  }, 60_000);
});
