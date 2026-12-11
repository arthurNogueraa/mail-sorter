import { afterEach, describe, expect, test } from "bun:test";
import { startSignedInApp, type startTestApp } from "./support/test-app";

type App = ReturnType<typeof startTestApp>;
let app: App | undefined;
let hook: ReturnType<typeof startHook> | undefined;
afterEach(() => {
  app?.close();
  hook?.stop();
});

/** Faux récepteur de webhook : garde les corps JSON reçus. */
function startHook(status = 200) {
  const received: Record<string, unknown>[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      received.push((await req.json()) as Record<string, unknown>);
      return new Response("ok", { status });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}/hook/s3cr3t-t0ken`,
    received,
    stop: () => server.stop(true),
  };
}

const MIN = 60_000;

/** Données de départ : une Boîte en pause, un email abandonné, un Fournisseur à 90 % de son budget. */
async function withProblems(a: App) {
  const { json: provider } = await a.call("POST", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "k",
  });
  await a.call("PATCH", `/api/providers/${provider.id}`, { monthlyBudget: 10 });
  const { json: mailbox } = await a.call("POST", "/api/mailboxes", {
    name: "Perso",
    host: "imap.example.org",
    port: 993,
    security: "tls",
    username: "moi",
    password: "pw",
  });
  const db = a.db();
  db.run("UPDATE mailboxes SET paused_reason = 'Identifiants refusés par le serveur IMAP.' WHERE id = ?", [
    mailbox.id,
  ]);
  db.run(
    `INSERT INTO processed_emails (mailbox_id, email_key, folder, uid, uid_validity, status, created_at, attempts, last_error)
     VALUES (?, 'k1', 'INBOX', 1, '1', 'abandoned', ?, 4, 'non conforme')`,
    [mailbox.id, new Date(a.now()).toISOString()],
  );
  db.run(
    `INSERT INTO model_calls (provider_id, model, input_tokens, output_tokens, cost, created_at) VALUES (?, 'm', 1, 1, 9, ?)`,
    [provider.id, new Date(a.now()).toISOString()],
  );
  return { provider, mailbox };
}

describe("alertes", () => {
  test("liste des problèmes en cours : Boîte en pause, emails abandonnés, budget", async () => {
    app = await startSignedInApp();
    const { mailbox, provider } = await withProblems(app);
    const alerts = (await app.call("GET", "/api/alerts")).json;
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: `mailbox-paused:${mailbox.id}`,
          severity: "error",
          mailbox: { id: mailbox.id, name: "Perso" },
          message: expect.stringContaining("Identifiants refusés"),
        }),
        expect.objectContaining({
          key: `abandoned:${mailbox.id}`,
          message: expect.stringContaining("1 email abandonné"),
        }),
        expect.objectContaining({
          key: `budget-warning:${provider.id}`,
          provider: { id: provider.id, name: "OR" },
          message: expect.stringContaining("90 %"),
        }),
      ]),
    );
  });

  test("webhook : URL gardée secrète, bouton de test", async () => {
    app = await startSignedInApp();
    hook = startHook();
    const saved = await app.call("PUT", "/api/settings/alerts", { webhookUrl: hook.url });
    expect(saved.status).toBe(200);
    expect(saved.text).not.toContain("s3cr3t-t0ken");
    expect(saved.json.webhook.configured).toBe(true);
    const t = await app.call("POST", "/api/alerts/webhook/test");
    expect(t.json).toEqual({ ok: true, status: 200 });
    expect(hook.received[0]).toMatchObject({ type: "test", app: { name: "mail-sorter", version: "1.2.3" } });
    expect(String(hook.received[0]?.text)).toContain("mail-sorter");
    expect((await app.call("PUT", "/api/settings/alerts", { webhookUrl: "ftp://x" })).status).toBe(400);
  });

  test("regroupement : au plus une alerte par heure et par problème", async () => {
    app = await startSignedInApp();
    hook = startHook();
    const { mailbox } = await withProblems(app);
    await app.call("PUT", "/api/settings/alerts", { webhookUrl: hook.url });
    await app.background();
    expect(hook.received).toHaveLength(3);
    const paused = hook.received.find(
      (r) => (r.alert as { key: string }).key === `mailbox-paused:${mailbox.id}`,
    );
    expect(paused).toEqual({
      type: "alert",
      app: { name: "mail-sorter", version: "1.2.3" },
      sentAt: "2026-12-11T10:00:00.000Z",
      alert: {
        key: `mailbox-paused:${mailbox.id}`,
        kind: "mailbox-paused",
        severity: "error",
        message: expect.stringContaining("Identifiants refusés"),
        mailbox: { id: mailbox.id, name: "Perso" },
      },
      text: expect.stringContaining("Perso"),
    });

    app.advanceClock(30 * MIN);
    await app.background();
    expect(hook.received).toHaveLength(3);
    app.advanceClock(31 * MIN);
    await app.background();
    expect(hook.received).toHaveLength(6);
  });

  test("résumé quotidien à 18 h, seulement s'il y a eu de l'activité", async () => {
    app = await startSignedInApp();
    hook = startHook();
    await app.call("PUT", "/api/settings/alerts", {
      webhookUrl: hook.url,
      summary: { enabled: true, hour: 18 },
    });
    const { json: mailbox } = await app.call("POST", "/api/mailboxes", {
      name: "Perso",
      host: "imap.example.org",
      port: 993,
      security: "tls",
      username: "moi",
      password: "pw",
    });
    const db = app.db();
    db.run("INSERT INTO profiles (id, name, created_at) VALUES (9, 'P', 'x')");
    const decision = (status: string, path: string | null, key: string) =>
      db.run(
        `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
           status, retained, duration_ms, created_at) VALUES (?, 'INBOX', 1, ?, 's', 'f', 'r', 9, 1, ?, ?, 1, ?)`,
        [
          mailbox.id,
          key,
          status,
          JSON.stringify(path ? [{ id: "x", path }] : []),
          new Date(app?.now() ?? 0).toISOString(),
        ],
      );
    decision("applied", "Pro > Factures", "a");
    decision("applied", "Pro > Factures", "b");
    decision("applied", "Newsletters", "c");
    decision("kept", null, "d");
    db.run("INSERT INTO providers (id, name, kind, created_at) VALUES (5, 'OR', 'openai-compatible', 'x')");
    db.run(
      "INSERT INTO model_calls (provider_id, model, input_tokens, output_tokens, cost, created_at) VALUES (5, 'm', 1, 1, 0.25, ?)",
      [new Date(app.now()).toISOString()],
    );

    await app.background();
    expect(hook.received.filter((r) => r.type === "daily-summary")).toHaveLength(0);
    // 18 h 05 à Paris = 17 h 05 UTC.
    app.advanceClock((7 * 60 + 5) * MIN);
    await app.background();
    await app.background();
    const summaries = hook.received.filter((r) => r.type === "daily-summary");
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      date: "2026-12-11",
      costOfDay: 0.25,
      mailboxes: [
        {
          id: mailbox.id,
          name: "Perso",
          sorted: 3,
          keptInPlace: 1,
          simulated: 0,
          failed: 0,
          byCategory: [
            { category: "Pro > Factures", count: 2 },
            { category: "Newsletters", count: 1 },
          ],
        },
      ],
    });
    expect(String(summaries[0]?.text)).toContain("Pro > Factures : 2");

    // Lendemain sans activité : pas de résumé.
    app.advanceClock(24 * 60 * MIN);
    await app.background();
    expect(hook.received.filter((r) => r.type === "daily-summary")).toHaveLength(1);
  });
});
