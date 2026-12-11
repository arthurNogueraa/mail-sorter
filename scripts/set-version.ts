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
// Le champ visé doit exister ; qu'il porte déjà la bonne valeur n'est pas une erreur (relance, tag = version du dépôt).
const edit = (path: string, pattern: RegExp | string, replacement: string) => {
  const file = join(root, path);
  const before = readFileSync(file, "utf8");
  const found = typeof pattern === "string" ? before.includes(pattern) : pattern.test(before);
  if (!found && !before.includes(replacement)) throw new Error(`champ introuvable dans ${path}`);
  writeFileSync(
    file,
    typeof pattern === "string"
      ? before.replaceAll(pattern, replacement)
      : before.replace(pattern, replacement),
  );
};
const jsonVersion = /"version":\s*"[^"]*"/;
edit("apps/server/package.json", jsonVersion, `"version": "${version}"`);
edit("apps/desktop/src-tauri/tauri.conf.json", jsonVersion, `"version": "${version}"`);
edit("apps/desktop/src-tauri/Cargo.toml", /^version = "[^"]*"/m, `version = "${version}"`);
const repository = process.argv[3];
if (repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    console.error(`Dépôt attendu au format propriétaire/nom, reçu : « ${repository} »`);
    process.exit(2);
  }
  edit(
    "apps/server/src/build-info.ts",
    /RELEASE_REPOSITORY: string \| null = [^;]+;/,
    `RELEASE_REPOSITORY: string | null = ${JSON.stringify(repository)};`,
  );
  edit("apps/desktop/src-tauri/tauri.conf.json", "VOTRE-COMPTE/mail-sorter", repository);
}
console.log(`Version ${version} appliquée${repository ? ` (dépôt ${repository})` : ""}.`);
