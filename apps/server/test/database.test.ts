import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseError, type Migration, openDatabase } from "../src/db/database";

const dirs: string[] = [];
function freshDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mail-sorter-db-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const v1: Migration[] = [
  { id: "0000_notes", sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);" },
];
const v2: Migration[] = [
  ...v1,
  { id: "0001_tags", sql: "CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT);" },
];

describe("ouverture de la base", () => {
  test("sur un répertoire vide, crée la base et applique toutes les migrations", () => {
    const dataDir = freshDataDir();
    const opened = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    expect(opened.appliedNow).toEqual(["0000_notes"]);
    expect(existsSync(join(dataDir, "mail-sorter.sqlite"))).toBe(true);
    opened.db.run("INSERT INTO notes (text) VALUES ('bonjour')");
    expect(opened.db.query("SELECT text FROM notes").get()).toEqual({ text: "bonjour" });
    opened.db.close();
  });

  test("avant une nouvelle migration, copie la base sous le nom de l'ancienne version", () => {
    const dataDir = freshDataDir();
    const first = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    first.db.run("INSERT INTO notes (text) VALUES ('avant')");
    first.db.close();

    const unchanged = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    expect(unchanged.appliedNow).toEqual([]);
    expect(unchanged.backupPath).toBeUndefined();
    unchanged.db.close();

    const opened = openDatabase(dataDir, { appVersion: "1.1.0", migrations: v2 });
    expect(opened.appliedNow).toEqual(["0001_tags"]);
    expect(opened.backupPath).toBeDefined();
    const backupName = (opened.backupPath ?? "").split(/[\\/]/).pop() ?? "";
    expect(backupName.startsWith("mail-sorter.1.0.0")).toBe(true);
    expect(backupName.endsWith(".sqlite")).toBe(true);
    expect(opened.db.query("SELECT text FROM notes").get()).toEqual({ text: "avant" });
    opened.db.close();

    const backup = new Database(opened.backupPath ?? "", { readonly: true });
    expect(backup.query("SELECT text FROM notes").get()).toEqual({ text: "avant" });
    expect(backup.query("SELECT name FROM sqlite_master WHERE name = 'tags'").get()).toBeNull();
    backup.close();
  });

  test("ne garde que les 3 copies pré-migration les plus récentes", () => {
    const dataDir = freshDataDir();
    const migrations: Migration[] = [];
    for (let i = 0; i <= 5; i++) {
      migrations.push({ id: `000${i}_t${i}`, sql: `CREATE TABLE t${i} (id INTEGER);` });
      openDatabase(dataDir, { appVersion: `1.${i}.0`, migrations: [...migrations] }).db.close();
    }
    const kept = readdirSync(join(dataDir, "backups")).sort();
    expect(kept).toHaveLength(3);
    expect(kept.map((n) => n.split(".").slice(1, 4).join("."))).toEqual(["1.2.0", "1.3.0", "1.4.0"]);
  });

  test("une migration en échec remet la base dans son état d'avant et nomme la migration fautive", () => {
    const dataDir = freshDataDir();
    const first = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    first.db.run("INSERT INTO notes (text) VALUES ('avant')");
    first.db.close();

    const broken: Migration[] = [...v2, { id: "0002_casse", sql: "CREATE TABLE ( pas du SQL" }];
    let caught: unknown;
    try {
      openDatabase(dataDir, { appVersion: "1.1.0", migrations: broken });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DatabaseError);
    expect((caught as DatabaseError).kind).toBe("migration-failed");
    expect((caught as DatabaseError).message).toContain("0002_casse");

    const reopened = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    expect(reopened.appliedNow).toEqual([]);
    expect(reopened.db.query("SELECT text FROM notes").get()).toEqual({ text: "avant" });
    expect(reopened.db.query("SELECT name FROM sqlite_master WHERE name = 'tags'").get()).toBeNull();
    reopened.db.close();
  });

  test("un binaire plus ancien refuse une base au schéma plus récent, sans la modifier", () => {
    const dataDir = freshDataDir();
    openDatabase(dataDir, { appVersion: "1.1.0", migrations: v2 }).db.close();

    let caught: unknown;
    try {
      openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(DatabaseError);
    expect((caught as DatabaseError).kind).toBe("newer-schema");
    expect((caught as DatabaseError).message).toContain("1.1.0");
    expect((caught as DatabaseError).message).toContain("1.0.0");

    const again = openDatabase(dataDir, {
      appVersion: "1.2.0",
      migrations: [...v2, { id: "0002_x", sql: "CREATE TABLE x (id INTEGER);" }],
    });
    const backupName = (again.backupPath ?? "").split(/[\\/]/).pop() ?? "";
    expect(backupName.startsWith("mail-sorter.1.1.0.")).toBe(true);
    again.db.close();
  });
});
