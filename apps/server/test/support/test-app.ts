// Application complète en mémoire (vraie base SQLite temporaire, vrai coffre) pour tester l'API.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../src/app";
import { openDatabase } from "../../src/db/database";
import { migrations } from "../../src/db/migrations";
import { FileKeyStore } from "../../src/secrets/file-key-store";
import { openSecretVault } from "../../src/secrets/secret-vault";

export function startTestApp() {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-api-"));
  const boot = () => {
    const { db } = openDatabase(dataDir, { appVersion: "1.2.3", migrations });
    const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
    return { db, app: createApp({ version: "1.2.3", dataDir, db, vault }) };
  };
  let { db, app } = boot();
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.fetch(
      new Request(`http://local${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await res.text();
    const isJson = res.headers.get("content-type")?.includes("json");
    return { status: res.status, text, json: isJson && text ? JSON.parse(text) : undefined };
  };
  return {
    dataDir,
    call,
    /** Redémarre l'application sur le même répertoire de données (ex. après perte de la clé). */
    restart() {
      db.close();
      ({ db, app } = boot());
    },
    close() {
      db.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
