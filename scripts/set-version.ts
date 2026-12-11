// Fixe la version de tous les livrables à partir du tag (v1.2.3 → 1.2.3) : binaire, app installée, coquille.
// Usage : bun scripts/set-version.ts 1.2.3
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const version = (process.argv[2] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Version SemVer attendue (ex. 1.2.3), reçu : « ${process.argv[2] ?? ""} »`);
  process.exit(2);
}
const root = join(import.meta.dir, "..");
const edit = (path: string, change: (s: string) => string) => {
  const file = join(root, path);
  const before = readFileSync(file, "utf8");
  const after = change(before);
  if (after === before) throw new Error(`version introuvable dans ${path}`);
  writeFileSync(file, after);
};
const setJsonVersion = (s: string) => s.replace(/"version":\s*"[^"]*"/, `"version": "${version}"`);
edit("apps/server/package.json", setJsonVersion);
edit("apps/desktop/src-tauri/tauri.conf.json", setJsonVersion);
edit("apps/desktop/src-tauri/Cargo.toml", (s) => s.replace(/^version = "[^"]*"/m, `version = "${version}"`));
console.log(`Version ${version} appliquée.`);
