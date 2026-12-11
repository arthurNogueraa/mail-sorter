import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBackup, readBackupInfo, restoreBackup } from "../src/backup/backup";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { FileKeyStore } from "../src/secrets/file-key-store";
import { openSecretVault } from "../src/secrets/secret-vault";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const PASSPHRASE = "une phrase de passe assez longue";

/** Installation de test : base migrée et coffre avec sa propre clé maîtresse. */
function install(ms = migrations) {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-backup-"));
  dirs.push(dataDir);
  const { db } = openDatabase(dataDir, { appVersion: "1.0.0", migrations: ms });
  const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
  return { dataDir, db, vault };
}
const workDir = () => {
  const d = mkdtempSync(join(tmpdir(), "mail-sorter-restore-"));
  dirs.push(d);
  return d;
};

function seed(src: ReturnType<typeof install>) {
  src.db.run("INSERT INTO providers (id, name, kind, created_at) VALUES (1, 'OR', 'openai-compatible', 'x')");
  src.vault.put("provider:1:api-key", "sk-cle-secrete-1234", "api-key");
  src.db.run(
    "INSERT INTO settings (key, value, updated_at) VALUES ('general.timezone', '\"America/Montreal\"', 'x')",
  );
  src.db.run("INSERT INTO sessions (token_hash, created_at, expires_at) VALUES ('h', 1, 2)");
}

describe("sauvegarde complète", () => {
  test("aller-retour vers une installation vierge : données restaurées, secrets re-chiffrés par la clé locale", () => {
    const src = install();
    seed(src);
    const file = createBackup({ db: src.db, vault: src.vault, passphrase: PASSPHRASE, appVersion: "1.0.0" });
    expect(new TextDecoder().decode(file)).not.toContain("sk-cle-secrete-1234");
    expect(readBackupInfo(file)).toMatchObject({
      ok: true,
      info: { appVersion: "1.0.0", migrations: migrations.length },
    });

    const dst = install();
    const r = restoreBackup({
      db: dst.db,
      vault: dst.vault,
      file,
      passphrase: PASSPHRASE,
      appVersion: "1.0.0",
      workDir: workDir(),
    });
    expect(r).toMatchObject({ ok: true, info: { secrets: 1 } });
    expect(dst.db.query("SELECT name FROM providers").all()).toEqual([{ name: "OR" }]);
    expect(dst.db.query("SELECT value FROM settings WHERE key = 'general.timezone'").get()).toEqual({
      value: '"America/Montreal"',
    });
    // La clé locale de destination déchiffre le secret ; les sessions de l'autre installation ne suivent pas.
    expect(dst.vault.reveal("provider:1:api-key")).toBe("sk-cle-secrete-1234");
    expect(dst.db.query("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  });

  test("phrase de passe incorrecte ou fichier altéré : refus, rien n'est modifié", () => {
    const src = install();
    seed(src);
    const file = createBackup({ db: src.db, vault: src.vault, passphrase: PASSPHRASE, appVersion: "1.0.0" });
    const dst = install();
    dst.db.run("INSERT INTO providers (id, name, kind, created_at) VALUES (7, 'Local', 'anthropic', 'x')");
    const wrong = restoreBackup({
      db: dst.db,
      vault: dst.vault,
      file,
      passphrase: "pas la bonne phrase",
      appVersion: "1",
      workDir: workDir(),
    });
    expect(wrong).toEqual({ ok: false, error: expect.stringContaining("Phrase de passe incorrecte") });
    const tampered = new Uint8Array(file);
    tampered[tampered.length - 40] = (tampered[tampered.length - 40] ?? 0) ^ 1;
    expect(
      restoreBackup({
        db: dst.db,
        vault: dst.vault,
        file: tampered,
        passphrase: PASSPHRASE,
        appVersion: "1",
        workDir: workDir(),
      }).ok,
    ).toBe(false);
    expect(
      restoreBackup({
        db: dst.db,
        vault: dst.vault,
        file: new TextEncoder().encode("bonjour"),
        passphrase: PASSPHRASE,
        appVersion: "1",
        workDir: workDir(),
      }),
    ).toEqual({
      ok: false,
      error: expect.stringContaining("pas une sauvegarde mail-sorter"),
    });
    expect(dst.db.query("SELECT name FROM providers").all()).toEqual([{ name: "Local" }]);
  });

  test("sauvegarde plus ancienne : restaurée puis migrée", () => {
    const old = install(migrations.slice(0, 5));
    old.db.run(
      "INSERT INTO providers (id, name, kind, created_at) VALUES (1, 'Ancien', 'openai-compatible', 'x')",
    );
    const file = createBackup({ db: old.db, vault: old.vault, passphrase: PASSPHRASE, appVersion: "0.1.0" });
    const dst = install();
    const r = restoreBackup({
      db: dst.db,
      vault: dst.vault,
      file,
      passphrase: PASSPHRASE,
      appVersion: "1.0.0",
      workDir: workDir(),
    });
    expect(r.ok).toBe(true);
    expect(dst.db.query("SELECT name, monthly_budget FROM providers").all()).toEqual([
      { name: "Ancien", monthly_budget: null },
    ]);
  });

  test("sauvegarde plus récente : refusée avec un message clair", () => {
    const newer = install([...migrations, { id: "9999_futur", sql: "CREATE TABLE futur (x INTEGER)" }]);
    const file = createBackup({
      db: newer.db,
      vault: newer.vault,
      passphrase: PASSPHRASE,
      appVersion: "9.0.0",
    });
    const dst = install();
    const r = restoreBackup({
      db: dst.db,
      vault: dst.vault,
      file,
      passphrase: PASSPHRASE,
      appVersion: "1.0.0",
      workDir: workDir(),
    });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("plus récente") });
  });

  test("phrase de passe trop courte refusée à la création", () => {
    const src = install();
    expect(() =>
      createBackup({ db: src.db, vault: src.vault, passphrase: "court", appVersion: "1" }),
    ).toThrow(/12 caractères/);
  });
});
