import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { runMaintenance } from "../src/journal/maintenance";
import { Settings } from "../src/settings";
import { startSignedInApp, type startTestApp } from "./support/test-app";

const dirs: string[] = [];
let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => {
  app?.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NOW = Date.parse("2026-12-11T10:00:00Z");
const DAY = 86_400_000;

function db() {
  const dir = mkdtempSync(join(tmpdir(), "mail-sorter-retention-"));
  dirs.push(dir);
  const { db } = openDatabase(dir, { appVersion: "1", migrations });
  db.run(
    "INSERT INTO mailboxes (id, name, host, port, security, username, created_at) VALUES (1, 'B', 'h', 993, 'tls', 'u', 'x')",
  );
  for (const [key, ageDays] of [
    ["mid:recente", 10],
    ["mid:limite", 89],
    ["mid:ancienne", 120],
  ] as const) {
    const at = new Date(NOW - ageDays * DAY).toISOString();
    db.run(
      `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
         status, duration_ms, created_at, prompt) VALUES (1, 'INBOX', 1, ?, ?, 'x', ?, 1, 1, 'simulated', 1, ?, 'contenu')`,
      [key, key, at, at],
    );
    db.run(
      "INSERT INTO processed_emails (mailbox_id, email_key, folder, uid, uid_validity, status, created_at) VALUES (1, ?, 'INBOX', 1, '1', 'decided', ?)",
      [key, at],
    );
  }
  return db;
}

describe("rétention du journal", () => {
  test("90 jours par défaut : les décisions plus anciennes sont purgées, le registre est conservé", () => {
    const d = db();
    expect(runMaintenance(d, () => NOW)).toEqual({ purgedDecisions: 1 });
    expect(d.query("SELECT email_key FROM decisions ORDER BY email_key").all()).toEqual([
      { email_key: "mid:limite" },
      { email_key: "mid:recente" },
    ]);
    expect((d.query("SELECT COUNT(*) AS n FROM processed_emails").get() as { n: number }).n).toBe(3);
  });

  test("durée réglable dans l'application", () => {
    const d = db();
    new Settings(d).set("journal.retentionDays", 30);
    expect(runMaintenance(d, () => NOW)).toEqual({ purgedDecisions: 2 });
  });

  test("réglage exposé dans les réglages généraux, borné de 7 à 3650 jours", async () => {
    app = await startSignedInApp();
    expect((await app.call("GET", "/api/settings/general")).json.journalRetentionDays).toBe(90);
    expect((await app.call("PUT", "/api/settings/general", { journalRetentionDays: 3 })).status).toBe(400);
    const ok = await app.call("PUT", "/api/settings/general", { journalRetentionDays: 365 });
    expect(ok.json.journalRetentionDays).toBe(365);
    expect(ok.json.timezone).toBe("Europe/Paris");
  });
});
