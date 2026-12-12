// Passerelle MCP en stdio pour l'app installée : son serveur local change de port à chaque lancement, alors
// qu'un client comme Claude Desktop lance une commande fixe. `mail-sorter mcp --data-dir <dossier>` lit le
// port dans `server.json` (écrit par le serveur au démarrage) et relaie chaque message JSON-RPC (une ligne sur
// l'entrée standard) vers POST /mcp, avec le jeton de la variable MAIL_SORTER_MCP_TOKEN.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const SERVER_FILE = "server.json";

export type ServerInfo = { port: number; host: string; pid: number };

/** Adresse du serveur local d'après `server.json`, ou null s'il n'a jamais démarré. */
export function serverEndpoint(dataDir: string): string | null {
  const file = join(dataDir, SERVER_FILE);
  if (!existsSync(file)) return null;
  try {
    const info = JSON.parse(readFileSync(file, "utf8")) as ServerInfo;
    const host = info.host === "0.0.0.0" || info.host === "::" ? "127.0.0.1" : info.host;
    return `http://${host.includes(":") ? `[${host}]` : host}:${info.port}/mcp`;
  } catch {
    return null;
  }
}

/** Relaie un message ; renvoie la ligne à écrire sur la sortie standard, ou null (notification). */
export async function relay(
  line: string,
  o: { endpoint: string | null; token: string; fetchImpl?: typeof fetch },
): Promise<string | null> {
  let id: unknown = null;
  try {
    id = (JSON.parse(line) as { id?: unknown }).id ?? null;
  } catch {
    return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON illisible." } });
  }
  const fail = (message: string) =>
    id === null ? null : JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32000, message } });
  if (!o.endpoint)
    return fail("mail-sorter n'a jamais démarré sur ce dossier de données : ouvrez l'application.");
  try {
    const res = await (o.fetchImpl ?? fetch)(o.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${o.token}` },
      body: line,
    });
    if (res.status === 202) return null;
    const body = await res.text();
    if (res.ok) return body;
    const error = (() => {
      try {
        return (JSON.parse(body) as { error?: string }).error;
      } catch {
        return undefined;
      }
    })();
    return fail(error ?? `mail-sorter a répondu ${res.status}.`);
  } catch {
    return fail(
      "mail-sorter ne répond pas : ouvrez l'application (elle peut rester dans la barre de menus).",
    );
  }
}

export async function runStdioBridge(dataDir: string): Promise<number> {
  const token = process.env.MAIL_SORTER_MCP_TOKEN ?? "";
  if (!token) {
    console.error("MAIL_SORTER_MCP_TOKEN manquant : créez un jeton dans Réglages > Connexions IA.");
    return 2;
  }
  const rl = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  for await (const line of rl) {
    if (!line.trim()) continue;
    // Le port est relu à chaque message : l'application a pu redémarrer entre-temps.
    const out = await relay(line, { endpoint: serverEndpoint(dataDir), token });
    if (out !== null) process.stdout.write(`${out}\n`);
  }
  return 0;
}
