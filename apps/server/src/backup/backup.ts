import { Database } from "bun:sqlite";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseError, DB_FILE, openDatabase } from "../db/database";
import { migrations as localMigrations } from "../db/migrations";
import type { SecretKind, SecretVault } from "../secrets/secret-vault";

/**
 * Sauvegarde complète : un seul fichier, chiffré par une phrase de passe choisie (scrypt + AES-256-GCM).
 *
 * Format : `MSBACKUP` · longueur de l'en-tête (uint32 BE) · en-tête JSON (en clair, authentifié) ·
 * contenu chiffré · étiquette GCM (16 octets). Contenu, une fois déchiffré puis décompressé :
 * longueur des secrets (uint32 BE) · secrets en JSON · base SQLite (sans secrets ni sessions).
 */
const MAGIC = new TextEncoder().encode("MSBACKUP");
export const BACKUP_FORMAT_VERSION = 1;
export const MIN_PASSPHRASE = 12;
// Paramètres scrypt recommandés (OWASP) : N = 2^17, r = 8, p = 1.
const KDF = { name: "scrypt", N: 2 ** 17, r: 8, p: 1 } as const;
const MAX_N = 2 ** 20;

type Header = {
  format: number;
  appVersion: string;
  createdAt: string;
  /** Migrations appliquées dans la base sauvegardée : sert à refuser une sauvegarde plus récente. */
  migrations: number;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: "aes-256-gcm";
  iv: string;
};
type SecretEntry = { ref: string; kind: SecretKind; value: string };
export type BackupInfo = { appVersion: string; createdAt: string; migrations: number };

function deriveKey(passphrase: string, kdf: Header["kdf"]): Buffer {
  return scryptSync(passphrase.normalize("NFC"), Buffer.from(kdf.salt, "base64"), 32, {
    N: kdf.N,
    r: kdf.r,
    p: kdf.p,
    maxmem: 256 * kdf.N * kdf.r + 1024 * 1024,
  });
}

/** Tables de données copiées telles quelles (hors tables internes de SQLite et du migrateur). */
function dataTables(db: Database, schema = "main"): string[] {
  return db
    .query<{ name: string }, []>(
      `SELECT name FROM ${schema}.sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_migrations', '_app_meta') ORDER BY name`,
    )
    .all()
    .map((r) => r.name);
}

export function createBackup(opts: {
  db: Database;
  vault: SecretVault;
  passphrase: string;
  appVersion: string;
  now?: () => number;
  /** Dossier de travail pour la copie de la base (défaut : dossier temporaire du système). */
  tmpDir?: string;
}): Uint8Array {
  if (opts.passphrase.length < MIN_PASSPHRASE) {
    throw new Error(`Phrase de passe trop courte (${MIN_PASSPHRASE} caractères minimum).`);
  }
  // Secrets en clair, uniquement à l'intérieur du fichier chiffré ; ceux à ressaisir ne sont pas lisibles.
  const secrets: SecretEntry[] = opts.db
    .query<{ ref: string; kind: SecretKind }, []>(
      "SELECT ref, kind FROM secrets WHERE needs_reentry = 0 ORDER BY ref",
    )
    .all()
    .map((r) => ({ ...r, value: opts.vault.reveal(r.ref) }));

  // Copie cohérente de la base, sans les secrets chiffrés (clé locale) ni les sessions.
  const tmp = join(opts.tmpDir ?? tmpdir(), `mail-sorter-backup-${randomBytes(6).toString("hex")}.sqlite`);
  let dbBytes: Uint8Array;
  try {
    opts.db.run("VACUUM INTO ?", [tmp]);
    const copy = new Database(tmp);
    copy.run("DELETE FROM secrets");
    copy.run("DELETE FROM sessions");
    copy.run("VACUUM");
    copy.close();
    dbBytes = readFileSync(tmp);
  } finally {
    rmSync(tmp, { force: true });
  }
  const secretsJson = new TextEncoder().encode(JSON.stringify(secrets));
  const plain = new Uint8Array(4 + secretsJson.length + dbBytes.length);
  new DataView(plain.buffer).setUint32(0, secretsJson.length);
  plain.set(secretsJson, 4);
  plain.set(dbBytes, 4 + secretsJson.length);

  const header: Header = {
    format: BACKUP_FORMAT_VERSION,
    appVersion: opts.appVersion,
    createdAt: new Date((opts.now ?? Date.now)()).toISOString(),
    migrations: opts.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM _migrations").get()?.n ?? 0,
    kdf: { ...KDF, salt: randomBytes(16).toString("base64") },
    cipher: "aes-256-gcm",
    iv: randomBytes(12).toString("base64"),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const cipher = createCipheriv(
    "aes-256-gcm",
    deriveKey(opts.passphrase, header.kdf),
    Buffer.from(header.iv, "base64"),
  );
  // L'en-tête est authentifié : modifier la version ou les paramètres rend le fichier invalide.
  cipher.setAAD(headerBytes);
  const body = Buffer.concat([cipher.update(Bun.gzipSync(plain)), cipher.final()]);
  const out = new Uint8Array(MAGIC.length + 4 + headerBytes.length + body.length + 16);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(MAGIC.length, headerBytes.length);
  out.set(headerBytes, MAGIC.length + 4);
  out.set(body, MAGIC.length + 4 + headerBytes.length);
  out.set(cipher.getAuthTag(), out.length - 16);
  return out;
}

function parse(
  file: Uint8Array,
):
  | { ok: true; header: Header; headerBytes: Uint8Array; body: Uint8Array; tag: Uint8Array }
  | { ok: false; error: string } {
  const notBackup = { ok: false as const, error: "Ce fichier n'est pas une sauvegarde mail-sorter." };
  if (file.length < MAGIC.length + 4 + 16 || MAGIC.some((b, i) => file[i] !== b)) return notBackup;
  const len = new DataView(file.buffer, file.byteOffset).getUint32(MAGIC.length);
  const start = MAGIC.length + 4;
  if (start + len + 16 > file.length) return notBackup;
  const headerBytes = file.slice(start, start + len);
  let header: Header;
  try {
    header = JSON.parse(new TextDecoder().decode(headerBytes)) as Header;
  } catch {
    return notBackup;
  }
  if (header.format > BACKUP_FORMAT_VERSION) {
    return {
      ok: false,
      error: "Format de sauvegarde plus récent que cette version : mettez l'application à jour.",
    };
  }
  if (
    header.kdf?.name !== "scrypt" ||
    !(header.kdf.N > 1 && header.kdf.N <= MAX_N) ||
    header.kdf.r > 32 ||
    header.kdf.p > 16
  ) {
    return { ok: false, error: "Paramètres de chiffrement de la sauvegarde non pris en charge." };
  }
  return {
    ok: true,
    header,
    headerBytes,
    body: file.slice(start + len, file.length - 16),
    tag: file.slice(file.length - 16),
  };
}

/** Informations lisibles sans la phrase de passe (en-tête). */
export function readBackupInfo(
  file: Uint8Array,
): { ok: true; info: BackupInfo } | { ok: false; error: string } {
  const p = parse(file);
  if (!p.ok) return p;
  return {
    ok: true,
    info: { appVersion: p.header.appVersion, createdAt: p.header.createdAt, migrations: p.header.migrations },
  };
}

/**
 * Remplace toutes les données de l'installation par celles de la sauvegarde, dans une seule transaction.
 * La base sauvegardée est d'abord migrée (si elle est plus ancienne) dans un dossier de travail ; une
 * sauvegarde plus récente est refusée. Les secrets sont re-chiffrés par la clé maîtresse locale, et les
 * sessions sont supprimées (il faut se reconnecter, avec le mot de passe de la sauvegarde).
 */
export function restoreBackup(opts: {
  db: Database;
  vault: SecretVault;
  file: Uint8Array;
  passphrase: string;
  appVersion: string;
  workDir: string;
}): { ok: true; info: BackupInfo & { secrets: number } } | { ok: false; error: string } {
  const p = parse(opts.file);
  if (!p.ok) return p;
  let plain: Uint8Array;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      deriveKey(opts.passphrase, p.header.kdf),
      Buffer.from(p.header.iv, "base64"),
    );
    decipher.setAAD(p.headerBytes);
    decipher.setAuthTag(p.tag);
    plain = Bun.gunzipSync(Buffer.concat([decipher.update(p.body), decipher.final()]));
  } catch {
    return { ok: false, error: "Phrase de passe incorrecte ou fichier altéré." };
  }
  const secretsLen = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
  const secrets = JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + secretsLen))) as SecretEntry[];
  writeFileSync(join(opts.workDir, DB_FILE), plain.slice(4 + secretsLen));

  // Mise à niveau de la base sauvegardée avec les migrations de cette version.
  let restored: Database;
  try {
    restored = openDatabase(opts.workDir, { appVersion: opts.appVersion, migrations: localMigrations }).db;
  } catch (e) {
    if (e instanceof DatabaseError && e.kind === "newer-schema") {
      return {
        ok: false,
        error: `Cette sauvegarde vient de mail-sorter ${p.header.appVersion}, plus récente que cette version (${opts.appVersion}) : mettez l'application à jour avant de la restaurer.`,
      };
    }
    return { ok: false, error: `Sauvegarde illisible : ${(e as Error).message}` };
  }
  restored.close();

  const { db } = opts;
  db.run("ATTACH DATABASE ? AS restored", [join(opts.workDir, DB_FILE)]);
  db.run("PRAGMA foreign_keys = OFF");
  try {
    db.transaction(() => {
      for (const table of dataTables(db)) {
        db.run(`DELETE FROM main."${table}"`);
        const cols = db
          .query<{ name: string }, []>(`PRAGMA restored.table_info("${table}")`)
          .all()
          .map((c) => `"${c.name}"`)
          .join(", ");
        if (cols) db.run(`INSERT INTO main."${table}" (${cols}) SELECT ${cols} FROM restored."${table}"`);
      }
      db.run("DELETE FROM main.sqlite_sequence");
      db.run("INSERT INTO main.sqlite_sequence SELECT * FROM restored.sqlite_sequence");
      db.run("DELETE FROM main.sessions");
      db.run("DELETE FROM main.secrets");
      for (const s of secrets) opts.vault.put(s.ref, s.value, s.kind);
    })();
  } finally {
    db.run("PRAGMA foreign_keys = ON");
    db.run("DETACH DATABASE restored");
  }
  return {
    ok: true,
    info: {
      appVersion: p.header.appVersion,
      createdAt: p.header.createdAt,
      migrations: p.header.migrations,
      secrets: secrets.length,
    },
  };
}
