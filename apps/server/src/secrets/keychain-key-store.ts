import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEY_FILE } from "./file-key-store";
import type { KeyStore } from "./key-store";

export type KeychainBackend = {
  get(o: { service: string; name: string }): Promise<string | null>;
  set(o: { service: string; name: string; value: string }): Promise<void>;
  delete(o: { service: string; name: string }): Promise<boolean>;
};
/** Clé en attente d'écriture dans le trousseau (fichier 600, effacé dès l'écriture confirmée). */
export const PENDING_FILE = "master.key.pending";
const SERVICE = "mail-sorter";

const encode = (key: Uint8Array) => Buffer.from(key).toString("base64");
const decode = (s: string) => new Uint8Array(Buffer.from(s.trim(), "base64"));

/**
 * Clé maîtresse dans le trousseau du système (Keychain, Credential Manager, Secret Service) via
 * `Bun.secrets`. L'accès au trousseau est asynchrone : la clé est lue au démarrage, et toute nouvelle clé
 * (création, rotation) passe d'abord par un fichier « en attente » écrit de façon synchrone, effacé dès que
 * le trousseau a confirmé. Après un arrêt brutal, ce fichier est repris au démarrage suivant.
 */
export class KeychainKeyStore implements KeyStore {
  private current: Uint8Array | null;
  private pending: Promise<void> = Promise.resolve();

  private constructor(
    private readonly dataDir: string,
    private readonly name: string,
    private readonly backend: KeychainBackend,
    key: Uint8Array | null,
  ) {
    this.current = key;
  }

  /** Ouvre le trousseau ; renvoie null s'il est indisponible (l'appelant garde alors le fichier). */
  static async open(
    dataDir: string,
    backend: KeychainBackend = Bun.secrets,
  ): Promise<KeychainKeyStore | null> {
    // Un nom par répertoire de données : plusieurs installations ne se partagent pas la clé.
    const name = `master-key:${createHash("sha256").update(dataDir).digest("hex").slice(0, 16)}`;
    try {
      const pendingPath = join(dataDir, PENDING_FILE);
      const filePath = join(dataDir, KEY_FILE);
      // Ordre de priorité : clé en attente (rotation interrompue), clé du trousseau, ancien fichier de clé.
      const fromPending = existsSync(pendingPath) ? decode(readFileSync(pendingPath, "utf8")) : null;
      const fromKeychain = fromPending ? null : await backend.get({ service: SERVICE, name });
      const fromFile =
        fromPending || fromKeychain || !existsSync(filePath) ? null : decode(readFileSync(filePath, "utf8"));
      const key = fromPending ?? (fromKeychain ? decode(fromKeychain) : null) ?? fromFile;
      if (fromPending || fromFile) {
        await backend.set({ service: SERVICE, name, value: encode(key as Uint8Array) });
        rmSync(fromPending ? pendingPath : filePath, { force: true });
      }
      return new KeychainKeyStore(dataDir, name, backend, key);
    } catch {
      return null;
    }
  }

  read(): Uint8Array | null {
    return this.current;
  }

  write(key: Uint8Array): void {
    const pendingPath = join(this.dataDir, PENDING_FILE);
    writeFileSync(pendingPath, `${encode(key)}\n`, { mode: 0o600 });
    chmodSync(pendingPath, 0o600);
    this.current = key;
    this.pending = this.pending
      .then(() => this.backend.set({ service: SERVICE, name: this.name, value: encode(key) }))
      // Le fichier n'est effacé que si cette clé est toujours la dernière écrite.
      .then(() => {
        if (this.current === key) rmSync(pendingPath, { force: true });
      })
      .catch(() => {
        // Écriture refusée : le fichier en attente reste, il sera repris au prochain démarrage.
      });
  }

  /** Attend la fin des écritures dans le trousseau (tests, arrêt). */
  settled(): Promise<void> {
    return this.pending;
  }

  describe(): string {
    return `trousseau du système (service « ${SERVICE} », entrée « ${this.name} »)`;
  }
}
