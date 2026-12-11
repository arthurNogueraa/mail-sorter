import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseError, type Migration, openDatabase, restoreBeforeUpgrade } from "../src/db/database";

const dirs: string[] = [];
function freshDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mail-sorter-restore-"));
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

describe("restauration d'avant mise à jour", () => {
  test("remet la dernière copie pré-migration : l'ancienne version rouvre la base", () => {
    const dataDir = freshDataDir();
    const old = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    old.db.run("INSERT INTO notes (text) VALUES ('avant')");
    old.db.close();
    const upgraded = openDatabase(dataDir, { appVersion: "1.1.0", migrations: v2 });
    upgraded.db.run("INSERT INTO notes (text) VALUES ('après')");
    upgraded.db.close();

    const restored = restoreBeforeUpgrade(dataDir);
    expect(restored.fromVersion).toBe("1.0.0");

    const reopened = openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 });
    expect(reopened.db.query("SELECT text FROM notes").all()).toEqual([{ text: "avant" }]);
    reopened.db.close();
  });

  test("sans copie disponible, échoue avec un message clair", () => {
    const dataDir = freshDataDir();
    openDatabase(dataDir, { appVersion: "1.0.0", migrations: v1 }).db.close();
    expect(() => restoreBeforeUpgrade(dataDir)).toThrow(DatabaseError);
    expect(() => restoreBeforeUpgrade(dataDir)).toThrow(/aucune copie/i);
  });
});
