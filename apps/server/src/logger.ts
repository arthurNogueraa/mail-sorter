export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFormat = "text" | "json";
type Fields = Record<string, string | number | boolean | null | undefined>;

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
/**
 * Noms de champs jamais écrits en clair : secrets (mots de passe, clés, jetons, URL de webhook)
 * et contenu d'email. Filet de sécurité : les appelants ne passent normalement que des identifiants et des comptes.
 */
const SENSITIVE = /pass|secret|token|key|auth|cookie|url|subject|body|content|text|html|from|to$/i;

/** Journal du serveur : texte lisible par défaut, JSON (une ligne par entrée) avec `--log-format json`. */
export class Logger {
  private readonly write: (line: string) => void;
  private readonly now: () => number;

  constructor(
    private readonly opts: {
      format: LogFormat;
      /** Lu à chaque entrée : le niveau se règle dans l'application, sans redémarrage. */
      level: () => LogLevel;
      write?: (line: string) => void;
      now?: () => number;
    },
  ) {
    this.write = opts.write ?? ((l) => console.log(l));
    this.now = opts.now ?? Date.now;
  }

  /** Journal muet (tests, sous-commandes). */
  static silent(): Logger {
    return new Logger({ format: "text", level: () => "error", write: () => {} });
  }

  private log(level: LogLevel, msg: string, fields: Fields = {}): void {
    if (ORDER[level] < ORDER[this.opts.level()]) return;
    const safe: Fields = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) safe[k] = SENSITIVE.test(k) ? "[masqué]" : v;
    }
    const time = new Date(this.now()).toISOString();
    if (this.opts.format === "json") {
      this.write(JSON.stringify({ time, level, msg, ...safe }));
      return;
    }
    const extra = Object.entries(safe)
      .map(([k, v]) => `${k}=${typeof v === "string" && /\s/.test(v) ? JSON.stringify(v) : v}`)
      .join(" ");
    this.write(`${time} ${level.toUpperCase().padEnd(5)} ${msg}${extra ? ` ${extra}` : ""}`);
  }

  debug(msg: string, fields?: Fields) {
    this.log("debug", msg, fields);
  }
  info(msg: string, fields?: Fields) {
    this.log("info", msg, fields);
  }
  warn(msg: string, fields?: Fields) {
    this.log("warn", msg, fields);
  }
  error(msg: string, fields?: Fields) {
    this.log("error", msg, fields);
  }
}
