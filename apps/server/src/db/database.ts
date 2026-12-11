import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

export type Migration = { id: string; sql: string };
export type OpenOptions = { appVersion: string; migrations: Migration[] };
export type OpenedDatabase = { db: Database; appliedNow: string[]; backupPath?: string };

export const DB_FILE = "mail-sorter.sqlite";

export type DatabaseErrorKind = "migration-failed" | "newer-schema" | "no-backup";
export class DatabaseError extends Error {
  constructor(
    readonly kind: DatabaseErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "DatabaseError";
  }
}
export const BACKUP_DIR = "backups";

export const BACKUPS_KEPT = 3;

// Horodatage triable : date ISO puis compteur haute résolution pour départager deux copies de la même milliseconde.
function stamp(): string {
  const iso = new Date().toISOString().replace(/[:.]/g, "-");
  return `${iso}-${process.hrtime.bigint().toString().padStart(20, "0")}`;
}

const stampOf = (name: string) => name.split(".").at(-2) ?? "";

export function listBackups(dataDir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(join(dataDir, BACKUP_DIR));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith("mail-sorter.") && n.endsWith(".sqlite"))
    .sort((a, b) => stampOf(a).localeCompare(stampOf(b)))
    .map((n) => join(dataDir, BACKUP_DIR, n));
}

function pruneBackups(dataDir: string): void {
  const all = listBackups(dataDir);
  for (const old of all.slice(0, Math.max(0, all.length - BACKUPS_KEPT))) rmSync(old);
}

export function openDatabase(dataDir: string, { appVersion, migrations }: OpenOptions): OpenedDatabase {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, DB_FILE), { create: true, strict: true });
  db.run("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  db.run("CREATE TABLE IF NOT EXISTS _app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");

  const done = new Set(
    db
      .query<{ id: string }, []>("SELECT id FROM _migrations")
      .all()
      .map((r) => r.id),
  );
  const pending = migrations.filter((m) => !done.has(m.id));
  const previousVersion = db
    .query<{ value: string }, []>("SELECT value FROM _app_meta WHERE key = 'app_version'")
    .get()?.value;

  const known = new Set(migrations.map((m) => m.id));
  const unknown = [...done].filter((id) => !known.has(id));
  if (unknown.length > 0) {
    db.close();
    throw new DatabaseError(
      "newer-schema",
      `Cette base a été mise à jour par mail-sorter ${previousVersion ?? "(version inconnue)"}, plus récent que cette version (${appVersion}). ` +
        "Installez une version à jour, ou restaurez la copie d'avant la mise à jour avec : mail-sorter restore-before-upgrade --data-dir <dossier>.",
    );
  }

  let backupPath: string | undefined;
  if (pending.length > 0 && done.size > 0) {
    mkdirSync(join(dataDir, BACKUP_DIR), { recursive: true });
    backupPath = join(dataDir, BACKUP_DIR, `mail-sorter.${previousVersion ?? "inconnue"}.${stamp()}.sqlite`);
    db.run("VACUUM INTO ?", [backupPath]);
    pruneBackups(dataDir);
  }

  let current: Migration | undefined;
  try {
    db.transaction(() => {
      for (const m of pending) {
        current = m;
        db.run(m.sql);
        db.run("INSERT INTO _migrations (id, applied_at) VALUES (?, ?)", [m.id, new Date().toISOString()]);
      }
    })();
  } catch (e) {
    db.close();
    const dbPath = join(dataDir, DB_FILE);
    if (backupPath) {
      for (const suffix of ["-wal", "-shm"]) rmSync(dbPath + suffix, { force: true });
      copyFileSync(backupPath, dbPath);
    }
    const reason = e instanceof Error ? e.message : String(e);
    throw new DatabaseError(
      "migration-failed",
      `La migration ${current?.id} a échoué (${reason}). La base a été remise dans son état d'avant la mise à jour.`,
    );
  }
  db.run("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('app_version', ?)", [appVersion]);
  return { db, appliedNow: pending.map((m) => m.id), backupPath };
}

export type RestoreResult = { restoredFrom: string; fromVersion: string; replacedSavedAs?: string };

// Remet la copie pré-migration la plus récente à la place de la base courante.
// La base remplacée est mise de côté (préfixe « remplacee. », hors rotation) puis la copie utilisée est retirée.
export function restoreBeforeUpgrade(dataDir: string): RestoreResult {
  const latest = listBackups(dataDir).at(-1);
  if (!latest) {
    throw new DatabaseError(
      "no-backup",
      `Aucune copie d'avant mise à jour dans ${join(dataDir, BACKUP_DIR)}.`,
    );
  }
  const dbPath = join(dataDir, DB_FILE);
  let replacedSavedAs: string | undefined;
  if (existsSync(dbPath)) {
    replacedSavedAs = join(dataDir, BACKUP_DIR, `remplacee.${stamp()}.sqlite`);
    renameSync(dbPath, replacedSavedAs);
  }
  for (const suffix of ["-wal", "-shm"]) rmSync(dbPath + suffix, { force: true });
  copyFileSync(latest, dbPath);
  rmSync(latest);
  const fileName = latest.split(/[\\/]/).pop() ?? "";
  const fromVersion = fileName.split(".").slice(1, -2).join(".");
  return { restoredFrom: latest, fromVersion, replacedSavedAs };
}
