import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileKeyStore } from "../src/secrets/file-key-store";

const dirs: string[] = [];
function freshDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mail-sorter-key-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("sans clé enregistrée, read() renvoie null", () => {
  expect(new FileKeyStore(freshDataDir()).read()).toBeNull();
});

test("écrit la clé dans un fichier à part, lisible par le seul propriétaire, et la relit à l'identique", () => {
  const dataDir = freshDataDir();
  const key = new Uint8Array(32).map((_, i) => i * 7);
  new FileKeyStore(dataDir).write(key);

  expect(new FileKeyStore(dataDir).read()).toEqual(key);
  const files = readdirSync(dataDir);
  expect(files).toHaveLength(1);
  expect(files[0]).not.toContain(".sqlite");
  if (process.platform !== "win32") expect(statSync(join(dataDir, files[0] ?? "")).mode & 0o777).toBe(0o600);
});
