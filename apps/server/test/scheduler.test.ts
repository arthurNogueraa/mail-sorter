import type { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { Scheduler } from "../src/scheduling/scheduler";

const T0 = Date.parse("2026-12-11T10:00:00Z");
const MIN = 60_000;

/** Exécuteur de Passage simulé : chaque appel reste en cours jusqu'à ce que le test le termine. */
function fakeRunner() {
  const pending: { mailboxId: number; finish: () => void }[] = [];
  const calls: number[] = [];
  return {
    calls,
    pending,
    run: (mailboxId: number) =>
      new Promise<void>((resolve) => {
        calls.push(mailboxId);
        pending.push({ mailboxId, finish: resolve });
      }),
    finishAll() {
      for (const p of pending.splice(0)) p.finish();
    },
  };
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup(boxes = 1) {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-sched-"));
  dirs.push(dataDir);
  const { db } = openDatabase(dataDir, { appVersion: "1", migrations });
  db.run("INSERT INTO profiles (id, name, created_at) VALUES (1, 'P', 'x')");
  for (let i = 1; i <= boxes; i++) {
    db.run(
      `INSERT INTO mailboxes (id, name, host, port, security, username, created_at, profile_id, active, schedule, last_slot_at)
       VALUES (?, ?, 'h', 993, 'tls', 'u', 'x', 1, 1, '*/15 * * * *', ?)`,
      [i, `B${i}`, new Date(T0).toISOString()],
    );
  }
  let clock = T0;
  const runner = fakeRunner();
  const batches = fakeRunner();
  const scheduler = new Scheduler({
    db,
    runPassage: runner.run,
    runBackfillBatch: batches.run,
    now: () => clock,
    timezone: () => "Europe/Paris",
  });
  return {
    db,
    runner,
    batches,
    scheduler,
    advance: (ms: number) => {
      clock += ms;
    },
    statuses: () =>
      (db as Database)
        .query<{ mailbox_id: number; kind: string; status: string }, []>(
          "SELECT mailbox_id, kind, status FROM jobs ORDER BY id",
        )
        .all(),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("planificateur (horloge simulée)", () => {
  test("rien avant le créneau ; au créneau, un seul Passage, puis la tâche est terminée", async () => {
    const s = setup();
    s.advance(14 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([]);
    s.advance(1 * MIN);
    s.scheduler.tick();
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.runner.finishAll();
    await s.scheduler.idle();
    expect(s.statuses()).toEqual([{ mailbox_id: 1, kind: "scheduled", status: "done" }]);
  });

  test("si un Passage tourne encore, le créneau suivant de la même Boîte est sauté (et tracé)", async () => {
    const s = setup();
    s.advance(15 * MIN);
    s.scheduler.tick();
    s.advance(15 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.runner.finishAll();
    await s.scheduler.idle();
    expect(s.statuses().map((j) => j.status)).toEqual(["done", "skipped"]);
  });

  test("au plus 3 Boîtes en parallèle ; les suivantes démarrent quand une place se libère", async () => {
    const s = setup(5);
    s.advance(15 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toHaveLength(3);
    s.runner.pending.shift()?.finish();
    await flush();
    await flush();
    expect(s.runner.calls).toHaveLength(4);
    s.runner.finishAll();
    await flush();
    await flush();
    s.runner.finishAll();
    await s.scheduler.idle();
    expect(s.runner.calls.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  test("au démarrage : un seul Passage de reprise pour une Boîte en retard ; tâches en cours marquées interrompues", async () => {
    const s = setup();
    s.db.run(
      "INSERT INTO jobs (mailbox_id, kind, status, created_at) VALUES (1, 'scheduled', 'running', 'x')",
    );
    s.advance(3 * 60 * MIN);
    s.scheduler.start();
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.runner.finishAll();
    await s.scheduler.idle();
    expect(s.statuses()).toEqual([
      { mailbox_id: 1, kind: "scheduled", status: "interrupted" },
      { mailbox_id: 1, kind: "reprise", status: "done" },
    ]);
  });

  test("Pause globale : aucun Passage pendant la pause, un seul à la reprise", async () => {
    const s = setup();
    s.scheduler.pause(new Date(T0 + 60 * MIN));
    s.advance(45 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([]);
    expect(s.scheduler.status()).toMatchObject({
      paused: true,
      pausedUntil: new Date(T0 + 60 * MIN).toISOString(),
    });
    s.advance(16 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.runner.finishAll();
    await s.scheduler.idle();

    s.scheduler.pause(null);
    s.advance(60 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.scheduler.resume();
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1, 1]);
    s.runner.finishAll();
    await s.scheduler.idle();
  });

  test("une Boîte inactive ou sans Profil n'est jamais planifiée", () => {
    const s = setup(2);
    s.db.run("UPDATE mailboxes SET active = 0 WHERE id = 1");
    s.db.run("UPDATE mailboxes SET profile_id = NULL WHERE id = 2");
    s.advance(60 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([]);
  });

  test("une Boîte en pause ou en attente après une surcharge n'est pas planifiée", () => {
    const s = setup(2);
    s.db.run("UPDATE mailboxes SET paused_reason = 'Identifiants refusés' WHERE id = 1");
    s.db.run("UPDATE mailboxes SET backoff_until = ? WHERE id = 2", [new Date(T0 + 30 * MIN).toISOString()]);
    s.advance(15 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([]);
    s.advance(16 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([2]);
  });

  test("Rattrapage : un lot par tick quand il est dû ; le Passage planifié de la Boîte passe avant", async () => {
    const s = setup();
    s.db.run(
      `INSERT INTO backfills (id, mailbox_id, since, status, items, total, created_at, next_batch_at)
       VALUES (7, 1, '2026-01-01', 'running', '[]', 0, 'x', ?)`,
      [new Date(T0 + 10 * MIN).toISOString()],
    );
    s.scheduler.tick();
    expect(s.batches.calls).toEqual([]);
    s.advance(15 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    expect(s.batches.calls).toEqual([]);
    s.runner.finishAll();
    await s.scheduler.idle();
    s.scheduler.tick();
    expect(s.batches.calls).toEqual([7]);
    s.batches.finishAll();
    await s.scheduler.idle();
    expect(s.statuses().map((j) => j.kind)).toEqual(["scheduled", "backfill"]);
  });
});

describe("après une veille", () => {
  test("au réveil, un seul Passage de reprise pour les créneaux manqués, puis le rythme normal", async () => {
    const s = setup();
    s.scheduler.tick();
    // Mise en veille : aucun tick pendant 3 h, l'horloge avance d'un coup.
    s.advance(3 * 60 * MIN);
    s.scheduler.tick();
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1]);
    s.runner.finishAll();
    await s.scheduler.idle();
    s.advance(15 * MIN);
    s.scheduler.tick();
    expect(s.runner.calls).toEqual([1, 1]);
    s.runner.finishAll();
    await s.scheduler.idle();
  });
});
