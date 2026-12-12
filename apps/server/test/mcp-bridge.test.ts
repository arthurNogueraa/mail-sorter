// Passerelle MCP stdio de l'app installée : port lu dans server.json, relais, erreurs lisibles.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { relay, SERVER_FILE, serverEndpoint } from "../src/mcp/stdio-bridge";

const fakeFetch = (status: number, body: string) =>
  Object.assign(async () => new Response(body, { status }), {
    preconnect: () => {},
  }) as unknown as typeof fetch;

describe("passerelle MCP stdio", () => {
  test("adresse lue dans server.json (0.0.0.0 devient 127.0.0.1), absente si le serveur n'a jamais démarré", () => {
    const dir = mkdtempSync(join(tmpdir(), "ms-bridge-"));
    expect(serverEndpoint(dir)).toBeNull();
    writeFileSync(join(dir, SERVER_FILE), JSON.stringify({ port: 51234, host: "0.0.0.0", pid: 1 }));
    expect(serverEndpoint(dir)).toBe("http://127.0.0.1:51234/mcp");
  });

  test("relaie la réponse, ne répond rien à une notification, explique un refus ou un serveur arrêté", async () => {
    const req = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "ping" });
    const answer = JSON.stringify({ jsonrpc: "2.0", id: 7, result: {} });
    expect(
      await relay(req, { endpoint: "http://x/mcp", token: "t", fetchImpl: fakeFetch(200, answer) }),
    ).toBe(answer);
    expect(
      await relay(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }), {
        endpoint: "http://x/mcp",
        token: "t",
        fetchImpl: fakeFetch(202, ""),
      }),
    ).toBeNull();
    const refused = await relay(req, {
      endpoint: "http://x/mcp",
      token: "t",
      fetchImpl: fakeFetch(401, JSON.stringify({ error: "Jeton MCP invalide ou révoqué." })),
    });
    expect(JSON.parse(refused as string)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32000, message: "Jeton MCP invalide ou révoqué." },
    });
    const down = await relay(req, { endpoint: null, token: "t" });
    expect(JSON.parse(down as string).error.message).toContain("ouvrez l'application");
  });
});
