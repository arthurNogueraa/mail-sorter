// Point d'entrée du binaire : seul endroit qui touche au processus (argv, sortie, signaux).
import { mkdirSync } from "node:fs";
import ui from "../../web/index.html";
import pkg from "../package.json";
import { createServer } from "./app";
import { issueSetupCode, resetAdmin } from "./auth/auth-service";
import { DatabaseError, openDatabase, restoreBeforeUpgrade } from "./db/database";
import { migrations } from "./db/migrations";
import { runClassifyCli } from "./decision/classify-cli";
import { parseLaunchArgs } from "./launch-args";
import { Logger, type LogLevel } from "./logger";
import { MailboxService } from "./mailboxes/mailbox-service";
import { runMailboxesCli } from "./mailboxes/mailboxes-cli";
import { PassageService } from "./passages/passage-service";
import { ProfileService } from "./profiles/profile-service";
import { ProviderService } from "./providers/provider-service";
import { runProvidersCli } from "./providers/providers-cli";
import { FileKeyStore } from "./secrets/file-key-store";
import { openSecretVault } from "./secrets/secret-vault";
import { Settings } from "./settings";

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

// Journal créé tôt pour que les messages de démarrage suivent le format demandé. Le niveau vient des
// Réglages (relu à chaque entrée, sans redémarrage) dès que la base est ouverte.
let levelSource: () => LogLevel = () => "info";
const logger = new Logger({
  format: args.kind === "run" ? args.logFormat : "text",
  level: () => levelSource(),
});

mkdirSync(args.dataDir, { recursive: true });
let opened: ReturnType<typeof openDatabase>;
try {
  opened = openDatabase(args.dataDir, { appVersion: pkg.version, migrations });
} catch (e) {
  fail(e instanceof DatabaseError ? e.message : `ouverture de la base impossible : ${String(e)}`);
}
const appSettings = new Settings(opened.db);
levelSource = () => appSettings.get<LogLevel>("logs.level", "info");
if (opened.appliedNow.length > 0) logger.info(`Migrations appliquées : ${opened.appliedNow.join(", ")}`);

const keyStore = new FileKeyStore(args.dataDir);
const { vault, startup } = openSecretVault({ db: opened.db, keyStore });
if (startup.keyLost) {
  logger.warn(
    `Attention : la clé maîtresse a été perdue ou remplacée (${keyStore.describe()}). ` +
      "Une nouvelle clé a été générée ; les Boîtes sont en pause et leurs identifiants doivent être ressaisis.",
  );
} else if (startup.keyCreated) {
  logger.info(`Clé maîtresse créée : ${keyStore.describe()} (à inclure dans vos sauvegardes du volume).`);
}
if (args.kind === "reset-admin") {
  const code = resetAdmin(opened.db, vault);
  opened.db.close();
  console.log("Compte administrateur réinitialisé (mot de passe et double authentification).");
  console.log(`Nouveau code de configuration : ${code}`);
  console.log("Ouvrez l'interface et saisissez ce code pour choisir un nouveau mot de passe.");
  process.exit(0);
}
if (args.kind === "providers") {
  const code = await runProvidersCli(new ProviderService(opened.db, vault), args.action);
  opened.db.close();
  process.exit(code);
}
if (args.kind === "classify") {
  const providers = new ProviderService(opened.db, vault);
  const code = await runClassifyCli(
    { db: opened.db, providers, profiles: new ProfileService(opened.db, providers) },
    args.profileId,
    args.emlPath,
  );
  opened.db.close();
  process.exit(code);
}
if (args.kind === "mailboxes") {
  const mailboxService = new MailboxService(opened.db, vault);
  const providerService = new ProviderService(opened.db, vault);
  const passageService = new PassageService({
    db: opened.db,
    vault,
    mailboxes: mailboxService,
    providers: providerService,
    profiles: new ProfileService(opened.db, providerService),
  });
  const code = await runMailboxesCli(mailboxService, args.action, passageService);
  opened.db.close();
  process.exit(code);
}
if (args.checkOnly) {
  opened.db.close();
  console.log("Base prête (--check-only).");
  process.exit(0);
}

const setupCode = issueSetupCode(opened.db);
const { app, scheduler, background } = createServer({
  version: pkg.version,
  dataDir: args.dataDir,
  db: opened.db,
  vault,
  logger,
});
// Planification : reprise au démarrage, puis un tick régulier (intervalle réglable dans l'application).
scheduler.start();
const tickSeconds = Math.max(1, appSettings.get("scheduler.tickSeconds", 15));
const loop = () => {
  scheduler.tick();
  void background();
};
loop();
const ticker = setInterval(loop, tickSeconds * 1000);
const server = Bun.serve({
  hostname: args.host,
  port: args.port,
  routes: { "/": ui },
  fetch: app.fetch,
});
logger.info(`mail-sorter ${pkg.version} à l'écoute sur http://${server.hostname}:${server.port}`, {
  dataDir: args.dataDir,
});

if (setupCode) {
  // Le code s'affiche toujours, quel que soit le niveau réglé : sans lui, impossible de créer le compte.
  const banner = [
    "────────────────────────────────────────────────────────────",
    `Premier démarrage : code de configuration ${setupCode}`,
    "Ouvrez l'interface et saisissez ce code pour créer le compte administrateur.",
    "────────────────────────────────────────────────────────────",
  ];
  if (args.logFormat === "json")
    console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", msg: banner[1] }));
  else for (const line of banner) console.log(line);
}

const shutdown = async (signal: string) => {
  logger.info(`${signal} reçu : arrêt propre`);
  clearInterval(ticker);
  // Laisse au plus 10 s à un Passage en cours pour finir ; au-delà, il sera marqué interrompu au prochain démarrage.
  await Promise.race([scheduler.idle(), Bun.sleep(10_000)]);
  server.stop();
  opened.db.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
