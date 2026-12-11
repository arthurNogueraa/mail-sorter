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

async function decided(
  a: { user: string; password: string },
  subject: string,
  scores: Record<string, number>,
) {
  fx = await setupPassage(server(), a, { reply: decisionReply(scores, "Décision de test.") });
  const { app, mailbox } = fx;
  await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { simulation: false });
  await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
  await appendEmails(server(), a, "INBOX", [{ subject, messageId: `${subject}@edf.fr` }]);
  await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`);
  const [decision] = (await app.call("GET", `/api/decisions?mailboxId=${mailbox.id}`)).json;
  const profileId = (await app.call("GET", `/api/mailboxes/${mailbox.id}`)).json.profile.id;
  const examples = async () =>
    (await app.call("GET", `/api/profiles/${profileId}`)).json.version.content.pinnedExamples ?? [];
  return { app, decision, examples };
}

describe.skipIf(!HAS_DOCKER)("Ranger ailleurs (GreenMail)", () => {
  test("déplace l'email vers la Catégorie choisie, l'épingle comme exemple, puis l'annulation rétablit tout", async () => {
    const a = account(4);
    const { app, decision, examples } = await decided(a, "Lettre EDF", { pro: 0.7, pro_factures: 0.92 });
    const sep = await delimiterOf(server(), a);
    const factures = imapPath(["Pro", "Factures", "edf.fr"], sep);
    const newsletters = imapPath(["Newsletters", "edf.fr"], sep);
    expect(await subjectsIn(server(), a, factures)).toEqual(["Lettre EDF"]);

    const r = await app.call("POST", `/api/decisions/${decision.id}/correct`, { categoryId: "newsletters" });
    expect(r.status).toBe(200);
    expect(await subjectsIn(server(), a, newsletters)).toEqual(["Lettre EDF"]);
    expect(await subjectsIn(server(), a, factures)).toEqual([]);
    const after = (await app.call("GET", `/api/decisions/${decision.id}`)).json;
    expect(after).toMatchObject({
      status: "applied",
      destination: newsletters,
      retained: [{ id: "newsletters", path: "Newsletters" }],
      correctedAt: expect.any(String),
    });
    expect(await examples()).toMatchObject([
      { decisionId: decision.id, labels: ["newsletters"], email: { subject: "Lettre EDF" } },
    ]);

    const undo = await app.call("POST", `/api/decisions/${decision.id}/correct/undo`);
    expect(undo.status).toBe(200);
    expect(await subjectsIn(server(), a, factures)).toEqual(["Lettre EDF"]);
    expect(await subjectsIn(server(), a, newsletters)).toEqual([]);
    expect((await app.call("GET", `/api/decisions/${decision.id}`)).json).toMatchObject({
      status: "applied",
      destination: factures,
      retained: [{ id: "pro_factures", path: "Pro > Factures" }],
      correctedAt: null,
    });
    expect(await examples()).toEqual([]);
  }, 60_000);

  test("un email à vérifier se range en un geste ; « rester » le ramène dans son dossier d'origine", async () => {
    const a = account(5);
    const { app, decision } = await decided(a, "Devis cuisine", { pro: 0.3, pro_factures: 0.2 });
    expect(decision).toMatchObject({ status: "kept", action: { kind: "stay", reason: "uncertain" } });
    const factures = imapPath(["Pro", "Factures", "edf.fr"], await delimiterOf(server(), a));

    expect(
      (await app.call("POST", `/api/decisions/${decision.id}/correct`, { categoryId: "pro_factures" }))
        .status,
    ).toBe(200);
    expect(await subjectsIn(server(), a, factures)).toEqual(["Devis cuisine"]);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual([]);

    // Une Catégorie qui reste en place (Important) ramène l'email dans la boîte de réception.
    expect(
      (await app.call("POST", `/api/decisions/${decision.id}/correct`, { categoryId: "important" })).status,
    ).toBe(200);
    expect(await subjectsIn(server(), a, "INBOX")).toEqual(["Devis cuisine"]);
    expect((await app.call("GET", `/api/decisions/${decision.id}`)).json).toMatchObject({
      status: "kept",
      action: { kind: "stay", reason: "category" },
      retained: [{ id: "important", path: "Important" }],
    });

    expect(
      (await app.call("POST", `/api/decisions/${decision.id}/correct`, { categoryId: "inconnue" })).status,
    ).toBe(400);
  }, 60_000);
});
