import type { Database } from "bun:sqlite";
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import type { KeyStore } from "./key-store";

export type SecretKind = "password" | "api-key" | "webhook";
export type SecretStatus = "ok" | "needs-reentry" | "absent";
export type SecretDescription = { status: SecretStatus; masked: string };
/** Indice affichable : 4 derniers caractères d'une clé, origine d'une URL de webhook (le jeton est dans le chemin). */
function hintFor(kind: SecretKind, plaintext: string): string {
  if (kind === "api-key") return plaintext.slice(-4);
  if (kind === "webhook") {
    try {
      return new URL(plaintext).origin;
    } catch {
      return "";
    }
  }
  return "";
}
export type VaultStartup = { keyCreated: boolean; keyLost: boolean };

export class SecretNeedsReentryError extends Error {
  constructor(readonly ref: string) {
    super(`Le secret ${ref} doit être ressaisi (clé maîtresse perdue ou remplacée).`);
    this.name = "SecretNeedsReentryError";
  }
}

/** Empreinte non réversible de la clé, gardée en base pour reconnaître une clé perdue ou remplacée. */
export function keyFingerprint(key: Uint8Array): string {
  return createHmac("sha256", key).update("mail-sorter:master-key-id").digest("hex").slice(0, 32);
}

export type OpenVaultOptions = { db: Database; keyStore: KeyStore };

export class SecretVault {
  constructor(
    private readonly db: Database,
    private key: Uint8Array,
    private readonly keyStore: KeyStore,
  ) {}

  /**
   * Nouvelle clé maîtresse : tous les secrets lisibles sont re-chiffrés dans une transaction,
   * et la clé n'est enregistrée qu'en dernier ; si cet enregistrement échoue, rien ne change.
   */
  rotate(): void {
    const newKey = new Uint8Array(randomBytes(32));
    const rows = this.db
      .query<{ ref: string; kind: SecretKind }, []>("SELECT ref, kind FROM secrets WHERE needs_reentry = 0")
      .all();
    const plain = rows.map((r) => ({ ...r, value: this.reveal(r.ref) }));
    const oldKey = this.key;
    this.db.transaction(() => {
      this.key = newKey;
      try {
        for (const r of plain) this.put(r.ref, r.value, r.kind);
        this.db.run("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('master_key_id', ?)", [
          keyFingerprint(newKey),
        ]);
        this.keyStore.write(newKey);
      } catch (e) {
        this.key = oldKey;
        throw e;
      }
    })();
  }

  put(ref: string, plaintext: string, kind: SecretKind): void {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    this.db.run(
      `INSERT OR REPLACE INTO secrets (ref, kind, iv, ciphertext, tag, hint, needs_reentry, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        ref,
        kind,
        iv.toString("base64"),
        ciphertext.toString("base64"),
        cipher.getAuthTag().toString("base64"),
        hintFor(kind, plaintext),
        new Date().toISOString(),
      ],
    );
  }

  remove(ref: string): void {
    this.db.run("DELETE FROM secrets WHERE ref = ?", [ref]);
  }

  /** Seule vue d'un secret autorisée hors du serveur (API, UI, logs). */
  describe(ref: string): SecretDescription {
    const row = this.db
      .query<{ hint: string; needs_reentry: number; kind: SecretKind }, [string]>(
        "SELECT hint, needs_reentry, kind FROM secrets WHERE ref = ?",
      )
      .get(ref);
    if (!row) return { status: "absent", masked: "" };
    const masked = row.kind === "webhook" ? `${row.hint}/••••` : `••••${row.hint}`;
    return { status: row.needs_reentry ? "needs-reentry" : "ok", masked };
  }

  /** Usage interne uniquement (connexion IMAP, appel LLM) : ne jamais renvoyer par l'API ni journaliser. */
  reveal(ref: string): string {
    const row = this.db
      .query<{ iv: string; ciphertext: string; tag: string; needs_reentry: number }, [string]>(
        "SELECT iv, ciphertext, tag, needs_reentry FROM secrets WHERE ref = ?",
      )
      .get(ref);
    if (!row) throw new Error(`secret absent : ${ref}`);
    if (row.needs_reentry) throw new SecretNeedsReentryError(ref);
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(row.iv, "base64"));
    decipher.setAuthTag(Buffer.from(row.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]).toString(
      "utf8",
    );
  }
}

export function openSecretVault({ db, keyStore }: OpenVaultOptions): {
  vault: SecretVault;
  startup: VaultStartup;
} {
  let key = keyStore.read();
  const keyCreated = !key;
  if (!key) {
    key = new Uint8Array(randomBytes(32));
    keyStore.write(key);
  }
  const fingerprint = keyFingerprint(key);
  const known = db
    .query<{ value: string }, []>("SELECT value FROM _app_meta WHERE key = 'master_key_id'")
    .get()?.value;
  const keyLost = known !== undefined && known !== fingerprint;
  db.transaction(() => {
    if (keyLost) db.run("UPDATE secrets SET needs_reentry = 1");
    db.run("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('master_key_id', ?)", [fingerprint]);
  })();
  return { vault: new SecretVault(db, key, keyStore), startup: { keyCreated, keyLost } };
}
