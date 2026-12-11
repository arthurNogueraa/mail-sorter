import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { FileKeyStore, KEY_FILE } from "../src/secrets/file-key-store";
import type { KeyStore } from "../src/secrets/key-store";
import { openSecretVault, SecretNeedsReentryError } from "../src/secrets/secret-vault";

const dirs: string[] = [];
function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-vault-"));
  dirs.push(dataDir);
  const { db } = openDatabase(dataDir, { appVersion: "1.0.0", migrations });
  return { dataDir, db, keyStore: new FileKeyStore(dataDir) };
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const PASSWORD = "MotDePasse-IMAP-tres-secret-42";

describe("coffre de secrets", () => {
  test("relit un secret à l'identique, sans jamais l'écrire en clair dans la base", () => {
    const { dataDir, db, keyStore } = setup();
    const { vault } = openSecretVault({ db, keyStore });
    vault.put("boite:1:password", PASSWORD, "password");
    expect(vault.reveal("boite:1:password")).toBe(PASSWORD);
    db.close();
    const raw = readFileSync(join(dataDir, "mail-sorter.sqlite"));
    expect(raw.includes(Buffer.from(PASSWORD))).toBe(false);
  });

  test("décrit un secret sans le révéler : •••• + 4 derniers caractères pour une clé, •••• pour un mot de passe", () => {
    const { db, keyStore } = setup();
    const { vault } = openSecretVault({ db, keyStore });
    vault.put("fournisseur:1:api-key", "sk-or-v1-abcdefgh1234WXYZ", "api-key");
    vault.put("boite:1:password", PASSWORD, "password");
    expect(vault.describe("fournisseur:1:api-key")).toEqual({ status: "ok", masked: "••••WXYZ" });
    expect(vault.describe("boite:1:password")).toEqual({ status: "ok", masked: "••••" });
    expect(vault.describe("boite:2:password")).toEqual({ status: "absent", masked: "" });
  });

  test("au premier lancement, crée la clé ; ensuite, la réutilise", () => {
    const { db, keyStore } = setup();
    expect(openSecretVault({ db, keyStore }).startup).toEqual({ keyCreated: true, keyLost: false });
    expect(openSecretVault({ db, keyStore }).startup).toEqual({ keyCreated: false, keyLost: false });
  });

  test("clé perdue : nouvelle clé, secrets existants « à ressaisir », puis réutilisables après ressaisie", () => {
    const { dataDir, db, keyStore } = setup();
    openSecretVault({ db, keyStore }).vault.put("boite:1:password", PASSWORD, "password");
    rmSync(join(dataDir, KEY_FILE));

    const { vault, startup } = openSecretVault({ db, keyStore });
    expect(startup).toEqual({ keyCreated: true, keyLost: true });
    expect(vault.describe("boite:1:password").status).toBe("needs-reentry");
    expect(() => vault.reveal("boite:1:password")).toThrow(SecretNeedsReentryError);

    vault.put("boite:1:password", "nouveau-mot-de-passe", "password");
    expect(vault.describe("boite:1:password").status).toBe("ok");
    expect(vault.reveal("boite:1:password")).toBe("nouveau-mot-de-passe");
    expect(openSecretVault({ db, keyStore }).startup.keyLost).toBe(false);
  });

  test("la rotation re-chiffre tous les secrets avec une nouvelle clé, qui sert aux ouvertures suivantes", () => {
    const { dataDir, db, keyStore } = setup();
    const { vault } = openSecretVault({ db, keyStore });
    vault.put("boite:1:password", PASSWORD, "password");
    vault.put("fournisseur:1:api-key", "sk-cle-1234", "api-key");
    const keyBefore = readFileSync(join(dataDir, KEY_FILE), "utf8");

    vault.rotate();

    expect(readFileSync(join(dataDir, KEY_FILE), "utf8")).not.toBe(keyBefore);
    const reopened = openSecretVault({ db, keyStore });
    expect(reopened.startup.keyLost).toBe(false);
    expect(reopened.vault.reveal("boite:1:password")).toBe(PASSWORD);
    expect(reopened.vault.reveal("fournisseur:1:api-key")).toBe("sk-cle-1234");
  });

  test("si la nouvelle clé ne peut pas être enregistrée, la rotation n'a aucun effet", () => {
    const { db, keyStore } = setup();
    const { vault } = openSecretVault({ db, keyStore });
    vault.put("boite:1:password", PASSWORD, "password");
    const failingStore: KeyStore = {
      read: () => keyStore.read(),
      write: () => {
        throw new Error("disque plein");
      },
      describe: () => "test",
    };
    const fragile = openSecretVault({ db, keyStore: failingStore }).vault;
    expect(() => fragile.rotate()).toThrow("disque plein");

    const reopened = openSecretVault({ db, keyStore });
    expect(reopened.startup.keyLost).toBe(false);
    expect(reopened.vault.reveal("boite:1:password")).toBe(PASSWORD);
  });
});
