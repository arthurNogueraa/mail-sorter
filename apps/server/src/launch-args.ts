export type LaunchArgs =
  | {
      kind: "run";
      dataDir: string;
      host: string;
      port: number;
      checkOnly: boolean;
      logFormat: "text" | "json";
      /** App installée : jeton de session lu sur l'entrée standard. */
      desktop: boolean;
    }
  | { kind: "restore-before-upgrade"; dataDir: string }
  | { kind: "reset-admin"; dataDir: string }
  | { kind: "providers"; dataDir: string; action: ProvidersAction }
  | { kind: "mailboxes"; dataDir: string; action: MailboxesAction }
  | { kind: "classify"; dataDir: string; profileId: number; emlPath: string }
  | { kind: "healthcheck"; port: number }
  | { kind: "mcp"; dataDir: string }
  | { kind: "help"; text: string }
  | { kind: "error"; message: string };

export type ProvidersAction =
  | { name: "list" }
  | { name: "models"; providerId: number }
  | { name: "test"; providerId: number; model: string };

export type MailboxesAction = { name: "list" } | { name: "test" | "activate" | "passage"; mailboxId: number };

export const HELP_TEXT = `Krino (commande mail-sorter) : tri d'emails IMAP piloté par un modèle de langage

Usage :
  mail-sorter --data-dir <dossier> [--host <adresse>] [--port <port>] [--log-format text|json] [--check-only]
  mail-sorter restore-before-upgrade --data-dir <dossier>
  mail-sorter reset-admin --data-dir <dossier>
  mail-sorter providers list|models <id>|test <id> <modèle> --data-dir <dossier>
  mail-sorter mailboxes list|test <id>|activate <id>|passage <id> --data-dir <dossier>
  mail-sorter classify --profile <id> --eml <fichier.eml> --data-dir <dossier>
  mail-sorter healthcheck [--port <port>]
  mail-sorter mcp --data-dir <dossier>

  --data-dir <dossier>    Répertoire des données (base SQLite, clé, copies). Obligatoire.
  --host <adresse>        Adresse d'écoute. Défaut : 127.0.0.1 (0.0.0.0 dans l'image Docker).
  --port <port>           Port d'écoute. Défaut : 4810.
  --check-only            Ouvre et migre la base, puis s'arrête sans servir.
  --log-format text|json  Format des journaux : texte lisible (défaut) ou JSON, une ligne par entrée.
  --session-token-stdin   App installée (réservé à la coquille) : lit le jeton de session sur l'entrée
                          standard ; il remplace le compte admin et la clé va dans le trousseau du système.
  restore-before-upgrade  Remet la base dans son état d'avant la dernière mise à jour.
  reset-admin             Mot de passe oublié : réinitialise le compte admin et sa 2FA, affiche un nouveau
                          code de configuration. Boîtes, Fournisseurs et Profils sont conservés.
  providers               Outil de dev : lister les Fournisseurs, leurs modèles de décision, tester un appel.
  mailboxes               Outil de dev : lister, tester, activer une Boîte, lancer un Passage.
  classify                Outil de dev : classe un fichier .eml avec la Version courante d'un Profil.
  healthcheck             Vérifie que le serveur local répond (code 0, sinon 1) : sonde Docker.
  mcp                     Passerelle MCP en stdio vers le serveur lancé sur ce dossier (pour Claude Desktop) ;
                          jeton dans la variable MAIL_SORTER_MCP_TOKEN (Réglages > Connexions IA).
  --help                  Affiche cette aide.

Tout le reste se règle dans l'application.`;

function flagValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i === -1 ? undefined : argv[i + 1];
}

export function parseLaunchArgs(argv: string[]): LaunchArgs {
  if (argv.includes("--help")) return { kind: "help", text: HELP_TEXT };
  if (argv[0] === "healthcheck") {
    const port = Number(flagValue(argv, "--port") ?? "4810");
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return { kind: "error", message: "--port invalide" };
    return { kind: "healthcheck", port };
  }
  const dataDir = flagValue(argv, "--data-dir");
  if (!dataDir) return { kind: "error", message: "--data-dir est obligatoire" };
  if (argv[0] === "mcp") return { kind: "mcp", dataDir };
  if (argv[0] === "restore-before-upgrade") return { kind: "restore-before-upgrade", dataDir };
  if (argv[0] === "reset-admin") return { kind: "reset-admin", dataDir };
  if (argv[0] === "providers") {
    const action = parseProvidersAction(positionals(argv.slice(1)));
    return typeof action === "string"
      ? { kind: "error", message: action }
      : { kind: "providers", dataDir, action };
  }
  if (argv[0] === "classify") {
    const profileId = Number(flagValue(argv, "--profile"));
    const emlPath = flagValue(argv, "--eml");
    if (!Number.isInteger(profileId) || profileId < 1 || !emlPath) {
      return { kind: "error", message: "usage : classify --profile <id> --eml <fichier.eml>" };
    }
    return { kind: "classify", dataDir, profileId, emlPath };
  }
  if (argv[0] === "mailboxes") {
    const [name, id] = positionals(argv.slice(1));
    const mailboxId = Number(id);
    if (name === "list") return { kind: "mailboxes", dataDir, action: { name: "list" } };
    if (
      (name === "test" || name === "activate" || name === "passage") &&
      Number.isInteger(mailboxId) &&
      mailboxId > 0
    ) {
      return { kind: "mailboxes", dataDir, action: { name, mailboxId } };
    }
    return { kind: "error", message: "usage : mailboxes list | test <id> | activate <id> | passage <id>" };
  }
  const rawPort = flagValue(argv, "--port") ?? "4810";
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
    return { kind: "error", message: `--port invalide : ${rawPort} (attendu : entier de 1 à 65535)` };
  }
  const logFormat = flagValue(argv, "--log-format") ?? "text";
  if (logFormat !== "text" && logFormat !== "json") {
    return { kind: "error", message: `--log-format invalide : ${logFormat} (attendu : text ou json)` };
  }
  return {
    kind: "run",
    logFormat,
    dataDir,
    host: flagValue(argv, "--host") ?? "127.0.0.1",
    port,
    checkOnly: argv.includes("--check-only"),
    desktop: argv.includes("--session-token-stdin"),
  };
}

function parseProvidersAction([name, id, model]: string[]): ProvidersAction | string {
  const usage = "usage : providers list | models <id> | test <id> <modèle>";
  if (name === "list") return { name: "list" };
  const providerId = Number(id);
  if (!Number.isInteger(providerId) || providerId < 1) return usage;
  if (name === "models") return { name: "models", providerId };
  if (name === "test" && model) return { name: "test", providerId, model };
  return usage;
}

/** Arguments positionnels, sans --data-dir et sa valeur. */
function positionals(argv: string[]): string[] {
  return argv.filter((a, i, all) => a !== "--data-dir" && all[i - 1] !== "--data-dir");
}
