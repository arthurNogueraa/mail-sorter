import { afterEach, describe, expect, test } from "bun:test";
import { startSignedInApp, startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());
const TOKEN = "b".repeat(64);
const MIN = 60_000;

async function desktopApp() {
  const a = startTestApp({ desktopToken: TOKEN });
  await a.call("GET", `/__desktop/session?token=${TOKEN}`);
  return a;
}
async function pausedMailbox(a: ReturnType<typeof startTestApp>) {
  const { json: m } = await a.call("POST", "/api/mailboxes", {
    name: "Perso",
    host: "imap.example.org",
    port: 993,
    security: "tls",
    username: "moi",
    password: "pw",
  });
  a.db().run(
    "UPDATE mailboxes SET paused_reason = 'Identifiants refusés par le serveur IMAP.' WHERE id = ?",
    [m.id],
  );
  return m;
}

describe("vie en arrière-plan de l'app installée", () => {
  test("état du menu de l'icône : dernier tri, emails rangés aujourd'hui, alerte, Pause globale", async () => {
    app = await desktopApp();
    let tray = (await app.call("GET", "/api/desktop/tray")).json;
    expect(tray).toMatchObject({
      summary: "Aucun tri pour l'instant",
      alert: false,
      paused: false,
      updatesEnabled: true,
    });

    const { json: m } = await app.call("POST", "/api/mailboxes", {
      name: "Pro",
      host: "imap.example.org",
      port: 993,
      security: "tls",
      username: "moi",
      password: "pw",
    });
    const db = app.db();
    db.run("INSERT INTO profiles (id, name, created_at) VALUES (9, 'P', 'x')");
    const at = new Date(app.now() - 4 * MIN).toISOString();
    db.run(
      "INSERT INTO jobs (mailbox_id, kind, status, created_at, finished_at) VALUES (?, 'scheduled', 'done', ?, ?)",
      [m.id, at, at],
    );
    for (const key of ["a", "b"]) {
      db.run(
        `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
           status, duration_ms, created_at) VALUES (?, 'INBOX', 1, ?, 's', 'f', 'r', 9, 1, 'applied', 1, ?)`,
        [m.id, key, at],
      );
    }
    tray = (await app.call("GET", "/api/desktop/tray")).json;
    expect(tray.summary).toBe("Dernier tri il y a 4 min · 2 emails rangés aujourd'hui");

    await pausedMailbox(app);
    expect((await app.call("GET", "/api/desktop/tray")).json).toMatchObject({ alert: true, alerts: 1 });
    await app.call("POST", "/api/scheduler/pause", { duration: "1h" });
    expect((await app.call("GET", "/api/desktop/tray")).json).toMatchObject({
      paused: true,
      pausedUntil: "2026-12-11T11:00:00.000Z",
      pausedLabel: "Pause globale jusqu'à vendredi 12:00",
    });
  });

  test("notifications système : une par heure et par problème, puis le résumé quotidien ; lues une seule fois", async () => {
    app = await desktopApp();
    await pausedMailbox(app);
    await app.background();
    const first = (await app.call("GET", "/api/desktop/notifications")).json;
    expect(first).toEqual([
      { title: "mail-sorter", body: expect.stringContaining("Boîte « Perso » en pause") },
    ]);
    expect((await app.call("GET", "/api/desktop/notifications")).json).toEqual([]);
    app.advanceClock(30 * MIN);
    await app.background();
    expect((await app.call("GET", "/api/desktop/notifications")).json).toEqual([]);
    app.advanceClock(31 * MIN);
    await app.background();
    expect((await app.call("GET", "/api/desktop/notifications")).json).toHaveLength(1);
  });

  test("lancement à l'ouverture de session : proposé une fois qu'une Boîte est activée, réglable ensuite", async () => {
    app = await desktopApp();
    expect((await app.call("GET", "/api/desktop/autostart")).json).toEqual({
      enabled: false,
      suggest: false,
    });
    const m = await pausedMailbox(app);
    app.db().run("UPDATE mailboxes SET active = 1 WHERE id = ?", [m.id]);
    expect((await app.call("GET", "/api/desktop/autostart")).json).toEqual({ enabled: false, suggest: true });
    expect((await app.call("PUT", "/api/desktop/autostart", { enabled: true })).json).toEqual({
      enabled: true,
      suggest: false,
    });
    expect((await app.call("GET", "/api/desktop/tray")).json.autostart).toBe(true);
    // Refuser la proposition : elle ne revient plus.
    await app.call("PUT", "/api/desktop/autostart", { enabled: false });
    expect((await app.call("GET", "/api/desktop/autostart")).json).toEqual({
      enabled: false,
      suggest: false,
    });
  });

  test("message de la première fermeture : affiché une seule fois", async () => {
    app = await desktopApp();
    expect((await app.call("GET", "/api/desktop/tray")).json.trayHintShown).toBe(false);
    await app.call("POST", "/api/desktop/tray-hint");
    expect((await app.call("GET", "/api/desktop/tray")).json.trayHintShown).toBe(true);
  });

  test("Trier maintenant : un Passage par Boîte prête ; routes réservées à l'app installée", async () => {
    app = await desktopApp();
    expect((await app.call("POST", "/api/passages/run-all")).json).toEqual({ started: 0 });
    app.close();
    app = await startSignedInApp();
    expect((await app.call("GET", "/api/desktop/tray")).status).toBe(404);
  });
});
