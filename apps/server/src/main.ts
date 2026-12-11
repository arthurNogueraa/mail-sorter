// Point d'entrée du binaire : seul endroit qui touche au processus (argv, sortie, signaux).
import { mkdirSync } from "node:fs";
import pkg from "../package.json";
import { createApp } from "./app";
import { DatabaseError, openDatabase, restoreBeforeUpgrade } from "./db/database";
import { migrations } from "./db/migrations";
import { parseLaunchArgs } from "./launch-args";

function fail(message: string, code = 1): never {
  console.error(`Erreur : ${message}`);
  process.exit(code);
}

const args = parseLaunchArgs(process.argv.slice(2));
if (args.kind === "help") {
  console.log(args.text);
  process.exit(0);
}
if (args.kind === "error") fail(`${args.message}\nVoir mail-sorter --help`, 2);

if (args.kind === "restore-before-upgrade") {
  try {
    const r = restoreBeforeUpgrade(args.dataDir);
    console.log(`Base restaurée depuis la copie de la version ${r.fromVersion} (${r.restoredFrom}).`);
    if (r.replacedSavedAs) console.log(`La base remplacée est conservée dans ${r.replacedSavedAs}.`);
    process.exit(0);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
}

mkdirSync(args.dataDir, { recursive: true });
let opened: ReturnType<typeof openDatabase>;
try {
  opened = openDatabase(args.dataDir, { appVersion: pkg.version, migrations });
} catch (e) {
  fail(e instanceof DatabaseError ? e.message : `ouverture de la base impossible : ${String(e)}`);
}
if (opened.appliedNow.length > 0) console.log(`Migrations appliquées : ${opened.appliedNow.join(", ")}`);
if (args.checkOnly) {
  opened.db.close();
  console.log("Base prête (--check-only).");
  process.exit(0);
}

const app = createApp({ version: pkg.version, dataDir: args.dataDir });
const server = Bun.serve({ hostname: args.host, port: args.port, fetch: app.fetch });
console.log(
  `mail-sorter ${pkg.version} à l'écoute sur http://${server.hostname}:${server.port} (données : ${args.dataDir})`,
);

const shutdown = (signal: string) => {
  console.log(`${signal} reçu : arrêt propre`);
  server.stop();
  opened.db.close();
  process.exit(0);
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
