import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KeyStore } from "./key-store";

export const KEY_FILE = "master.key";

/** Clé maîtresse dans un fichier séparé de la base, lisible par le seul propriétaire. */
export class FileKeyStore implements KeyStore {
  private readonly path: string;

  constructor(dataDir: string) {
    this.path = join(dataDir, KEY_FILE);
  }

  read(): Uint8Array | null {
    if (!existsSync(this.path)) return null;
    return new Uint8Array(Buffer.from(readFileSync(this.path, "utf8").trim(), "base64"));
  }

  write(key: Uint8Array): void {
    mkdirSync(join(this.path, ".."), { recursive: true });
    writeFileSync(this.path, `${Buffer.from(key).toString("base64")}\n`, { mode: 0o600 });
    chmodSync(this.path, 0o600);
  }

  describe(): string {
    return this.path;
  }
}
