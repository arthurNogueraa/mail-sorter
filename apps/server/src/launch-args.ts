export type LaunchArgs =
  | { kind: "run"; dataDir: string; host: string; port: number; checkOnly: boolean }
  | { kind: "restore-before-upgrade"; dataDir: string }
  | { kind: "help"; text: string }
  | { kind: "error"; message: string };

export const HELP_TEXT = `mail-sorter : tri d'emails IMAP piloté par un modèle de langage

Usage :
  mail-sorter --data-dir <dossier> [--host <adresse>] [--port <port>] [--check-only]
  mail-sorter restore-before-upgrade --data-dir <dossier>

  --data-dir <dossier>    Répertoire des données (base SQLite, clé, copies). Obligatoire.
  --host <adresse>        Adresse d'écoute. Défaut : 127.0.0.1 (0.0.0.0 dans l'image Docker).
  --port <port>           Port d'écoute. Défaut : 4810.
  --check-only            Ouvre et migre la base, puis s'arrête sans servir.
  restore-before-upgrade  Remet la base dans son état d'avant la dernière mise à jour.
  --help                  Affiche cette aide.

Tout le reste se règle dans l'application.`;

function flagValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i === -1 ? undefined : argv[i + 1];
}

export function parseLaunchArgs(argv: string[]): LaunchArgs {
  if (argv.includes("--help")) return { kind: "help", text: HELP_TEXT };
  const dataDir = flagValue(argv, "--data-dir");
  if (!dataDir) return { kind: "error", message: "--data-dir est obligatoire" };
  if (argv[0] === "restore-before-upgrade") return { kind: "restore-before-upgrade", dataDir };
  const rawPort = flagValue(argv, "--port") ?? "4810";
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) {
    return { kind: "error", message: `--port invalide : ${rawPort} (attendu : entier de 1 à 65535)` };
  }
  return {
    kind: "run",
    dataDir,
    host: flagValue(argv, "--host") ?? "127.0.0.1",
    port,
    checkOnly: argv.includes("--check-only"),
  };
}
