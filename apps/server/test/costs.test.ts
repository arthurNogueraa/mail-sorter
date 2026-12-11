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
const DAY = 86_400_000;

async function sortEmails(f: PassageFixture, a: { user: string; password: string }, subjects: string[]) {
  await appendEmails(
    server(),
    a,
    "INBOX",
    subjects.map((s) => ({ subject: s, messageId: `${s.replace(/\W/g, "")}-${Math.random()}@x.fr` })),
  );
  return f.app.call("POST", `/api/mailboxes/${f.mailbox.id}/passages`);
}

describe.skipIf(!HAS_DOCKER)("coûts et budgets (GreenMail + faux LLM)", () => {
  test("coût annoncé par le Fournisseur : cumuls par jour, Boîte, Profil, Fournisseur ; coût du mois au tableau de bord", async () => {
    const a = account(7);
    fx = await setupPassage(server(), a);
    const { app, mailbox, profile, fake } = fx;
    fake.set({ usageCost: 0.002 });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await sortEmails(fx, a, ["Un", "Deux"]);

    const costs = (await app.call("GET", "/api/costs")).json;
    expect(costs.total).toBeCloseTo(0.004, 10);
    expect(costs.byDay).toEqual([
      { key: "2026-12-11", label: "2026-12-11", cost: expect.closeTo(0.004, 10), calls: 2 },
    ]);
    expect(costs.byMailbox[0]).toMatchObject({ key: String(mailbox.id), label: mailbox.name, calls: 2 });
    expect(costs.byProfile[0]).toMatchObject({ key: String(profile.id), label: "Perso", calls: 2 });
    expect(costs.byProvider[0]).toMatchObject({ label: "OR", calls: 2 });
    expect(costs.unpricedCalls).toBe(0);
    expect((await app.call("GET", "/api/dashboard")).json.costs.month).toBeCloseTo(0.004, 10);
  }, 90_000);

  test("sans coût annoncé : jetons × table de prix modifiable ; sinon l'appel est compté « sans prix »", async () => {
    const a = account(8);
    fx = await setupPassage(server(), a);
    const { app, mailbox, content } = fx;
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);
    await sortEmails(fx, a, ["Sans prix"]);
    expect((await app.call("GET", "/api/costs")).json).toMatchObject({ total: 0, unpricedCalls: 1 });

    const set = await app.call("POST", `/api/providers/${content.providerId}/prices`, {
      model: content.model,
      price: { inputPerMillion: 1000, outputPerMillion: 2000 },
    });
    expect(set.status).toBe(200);
    expect((await app.call("GET", `/api/providers/${content.providerId}/prices`)).json).toEqual([
      { model: content.model, inputPerMillion: 1000, outputPerMillion: 2000 },
    ]);
    await sortEmails(fx, a, ["Avec prix"]);
    // Le faux serveur annonce 5 jetons d'entrée et 1 de sortie : 5 × 1000 / 1e6 + 1 × 2000 / 1e6.
    expect((await app.call("GET", "/api/costs")).json.total).toBeCloseTo(0.007, 10);
  }, 90_000);

  test("budget mensuel : alerte à 80 %, Passages suspendus à 100 %, reprise au mois suivant ou en relevant le budget", async () => {
    const a = account(9);
    fx = await setupPassage(server(), a);
    const { app, mailbox, content, fake } = fx;
    fake.set({ usageCost: 0.002 });
    await app.call("PATCH", `/api/providers/${content.providerId}`, { monthlyBudget: 0.005 });
    await app.call("POST", `/api/mailboxes/${mailbox.id}/activate`);

    await sortEmails(fx, a, ["Un", "Deux"]);
    const p = (await app.call("GET", `/api/providers/${content.providerId}`)).json;
    expect(p.budget).toMatchObject({ monthly: 0.005, state: "warning" });
    expect(p.budget.spent).toBeCloseTo(0.004, 10);
    let dash = (await app.call("GET", "/api/dashboard")).json;
    expect(dash.mailboxes[0].alerts.join(" ")).toContain("80 %");

    await sortEmails(fx, a, ["Trois"]);
    const blocked = await sortEmails(fx, a, ["Quatre"]);
    expect(blocked.status).toBe(409);
    expect(blocked.json.error).toContain("Budget mensuel");
    dash = (await app.call("GET", "/api/dashboard")).json;
    expect(dash.mailboxes[0].alerts.join(" ")).toContain("Passages suspendus");
    // Le planificateur trace le créneau sauté au lieu d'échouer.
    // Premier tick : la Boîte prend son point de départ de Planification ; le créneau suivant tombe 15 min après.
    app.scheduler().tick();
    app.advanceClock(16 * 60_000);
    app.scheduler().tick();
    await app.scheduler().idle();
    const jobs = app
      .db()
      .query<{ status: string; error: string | null }, []>("SELECT status, error FROM jobs")
      .all();
    expect(jobs.at(-1)).toMatchObject({
      status: "skipped",
      error: expect.stringContaining("Budget mensuel"),
    });

    await app.call("PATCH", `/api/providers/${content.providerId}`, { monthlyBudget: 1 });
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(200);

    await app.call("PATCH", `/api/providers/${content.providerId}`, { monthlyBudget: 0.001 });
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(409);
    app.advanceClock(25 * DAY);
    expect((await app.call("POST", `/api/mailboxes/${mailbox.id}/passages`)).status).toBe(200);
  }, 90_000);
});
