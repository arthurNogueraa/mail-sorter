// Point d'entrée du binaire : seul endroit qui touche au processus (argv, sortie, signaux).
import { mkdirSync } from "node:fs";
import pkg from "../package.json";
import { createApp } from "./app";
import { parseLaunchArgs } from "./launch-args";

const args = parseLaunchArgs(process.argv.slice(2));
if (args.kind === "help") {
  console.log(args.text);
  process.exit(0);
}
if (args.kind === "error") {
  console.error(`Erreur : ${args.message}\nVoir mail-sorter --help`);
  process.exit(2);
}

mkdirSync(args.dataDir, { recursive: true });
const app = createApp({ version: pkg.version, dataDir: args.dataDir });
const server = Bun.serve({ hostname: args.host, port: args.port, fetch: app.fetch });
console.log(
  `mail-sorter ${pkg.version} à l'écoute sur http://${server.hostname}:${server.port} (données : ${args.dataDir})`,
);

const shutdown = (signal: string) => {
  console.log(`${signal} reçu : arrêt propre`);
  server.stop();
  process.exit(0);
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
