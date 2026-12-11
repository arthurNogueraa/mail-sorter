import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEY_FILE } from "../src/secrets/file-key-store";
import { type KeychainBackend, KeychainKeyStore, PENDING_FILE } from "../src/secrets/keychain-key-store";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const dir = () => {
  const d = mkdtempSync(join(tmpdir(), "mail-sorter-keychain-"));
  dirs.push(d);
  return d;
};
/** Trousseau en mémoire. */
function memoryBackend(): KeychainBackend & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get: async ({ service, name }) => store.get(`${service}/${name}`) ?? null,
    set: async ({ service, name, value }) => {
      store.set(`${service}/${name}`, value);
    },
    delete: async ({ service, name }) => store.delete(`${service}/${name}`),
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

test("nouvelle clé : écrite dans le trousseau, aucune trace sur disque une fois l'écriture confirmée", async () => {
  const d = dir();
  const backend = memoryBackend();
  const ks = (await KeychainKeyStore.open(d, backend)) as KeychainKeyStore;
  expect(ks.read()).toBeNull();
  ks.write(new Uint8Array(32).fill(7));
  await ks.settled();
  expect([...backend.store.values()]).toHaveLength(1);
  expect(existsSync(join(d, PENDING_FILE))).toBe(false);
  const again = (await KeychainKeyStore.open(d, backend)) as KeychainKeyStore;
  expect(again.read()).toEqual(new Uint8Array(32).fill(7));
  expect(again.describe()).toContain("trousseau");
});

test("arrêt brutal avant l'écriture dans le trousseau : la clé en attente est reprise au démarrage", async () => {
  const d = dir();
  const backend = memoryBackend();
  writeFileSync(join(d, PENDING_FILE), `${Buffer.from(new Uint8Array(32).fill(3)).toString("base64")}\n`, {
    mode: 0o600,
  });
  const ks = (await KeychainKeyStore.open(d, backend)) as KeychainKeyStore;
  expect(ks.read()).toEqual(new Uint8Array(32).fill(3));
  expect([...backend.store.values()]).toHaveLength(1);
  expect(existsSync(join(d, PENDING_FILE))).toBe(false);
});

test("clé d'une installation précédente en fichier : déplacée dans le trousseau", async () => {
  const d = dir();
  const backend = memoryBackend();
  writeFileSync(join(d, KEY_FILE), `${Buffer.from(new Uint8Array(32).fill(9)).toString("base64")}\n`, {
    mode: 0o600,
  });
  const ks = (await KeychainKeyStore.open(d, backend)) as KeychainKeyStore;
  expect(ks.read()).toEqual(new Uint8Array(32).fill(9));
  expect(existsSync(join(d, KEY_FILE))).toBe(false);
  await flush();
});

test("trousseau indisponible : null (l'appelant se replie sur le fichier)", async () => {
  const failing: KeychainBackend = {
    get: async () => {
      throw new Error("Secret Service absent");
    },
    set: async () => {},
    delete: async () => false,
  };
  expect(await KeychainKeyStore.open(dir(), failing)).toBeNull();
});
