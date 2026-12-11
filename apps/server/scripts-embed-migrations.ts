// Génère src/db/migrations/index.ts : les migrations SQL importées comme texte, pour le binaire unique.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dir, "src/db/migrations");
const journal = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8")) as {
  entries: { tag: string }[];
};
const lines = [
  "// Fichier généré par `bun run db:generate` : ne pas modifier à la main.",
  'import type { Migration } from "../database";',
  ...journal.entries.map((e, i) => `import m${i} from "./${e.tag}.sql" with { type: "text" };`),
  "",
  "export const migrations: Migration[] = [",
  ...journal.entries.map((e, i) => `  { id: "${e.tag}", sql: m${i} },`),
  "];",
  "",
];
writeFileSync(join(dir, "index.ts"), lines.join("\n"));
console.log(`${journal.entries.length} migration(s) embarquée(s)`);
