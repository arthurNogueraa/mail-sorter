// Fixe la version de tous les livrables à partir du tag (v1.2.3 → 1.2.3) : binaire, app installée, coquille.
// Avec le dépôt (propriétaire/nom), l'inscrit aussi pour la vérification des mises à jour et l'updater.
// Usage : bun scripts/set-version.ts 1.2.3 [propriétaire/nom]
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
const repository = process.argv[3];
if (repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    console.error(`Dépôt attendu au format propriétaire/nom, reçu : « ${repository} »`);
    process.exit(2);
  }
  edit("apps/server/src/build-info.ts", (s) =>
    s.replace(
      /RELEASE_REPOSITORY: string \| null = [^;]+;/,
      `RELEASE_REPOSITORY: string | null = ${JSON.stringify(repository)};`,
    ),
  );
  edit("apps/desktop/src-tauri/tauri.conf.json", (s) => s.replaceAll("VOTRE-COMPTE/mail-sorter", repository));
}
console.log(`Version ${version} appliquée${repository ? ` (dépôt ${repository})` : ""}.`);
