// Serveur MCP : désactivé par défaut, jetons, protocole, outils de conception des règles de tri, journal.
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
} from "./support/greenmail";
import { type PassageFixture, setupPassage } from "./support/passage-setup";

let gm: GreenMail | null = null;
beforeAll(async () => {
  if (HAS_DOCKER) gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());
let f: PassageFixture | undefined;
afterEach(() => f?.close());

describe.skipIf(!HAS_DOCKER)("serveur MCP", () => {
  test("accès, protocole et outils : créer, modifier, essayer une règle de tri", async () => {
    if (!gm) throw new Error("GreenMail absent");
    const a = GREENMAIL_ACCOUNTS[19] as { user: string; password: string };
    f = await setupPassage(gm, a);
    const { app, mailbox, profile } = f;
    let seq = 0;
    const rpc = (token: string | null, method: string, params?: unknown) =>
      app.call(
        "POST",
        "/mcp",
        { jsonrpc: "2.0", id: ++seq, method, params },
        { anonymous: true, headers: token ? { authorization: `Bearer ${token}` } : {} },
      );

    // Désactivé par défaut, puis jeton obligatoire.
    expect((await rpc(null, "ping")).status).toBe(403);
    await app.call("PUT", "/api/mcp", { enabled: true });
    expect((await rpc(null, "ping")).status).toBe(401);
    const created = await app.call("POST", "/api/mcp/tokens", { name: "Claude Desktop" });
    expect(created.status).toBe(201);
    const token = created.json.token as string;
    expect(token).toStartWith("msk_");
    // La valeur n'est jamais relue ensuite.
    expect(JSON.stringify((await app.call("GET", "/api/mcp")).json)).not.toContain(token);

    const init = await rpc(token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(init.json.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    const notified = await app.call(
      "POST",
      "/mcp",
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { anonymous: true, headers: { authorization: `Bearer ${token}` } },
    );
    expect(notified.status).toBe(202);
    const tools = (await rpc(token, "tools/list")).json.result.tools.map((t: { name: string }) => t.name);
    expect(tools).toEqual([
      "list_profiles",
      "get_profile",
      "list_templates",
      "list_decision_models",
      "list_mailboxes",
      "create_profile",
      "update_profile",
      "preview_profile",
      "get_improvement",
    ]);
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await rpc(token, "tools/call", { name, arguments: args })).json.result;

    // Pistes d'amélioration : rien n'a encore été trié dans ce test.
    expect((await call("get_improvement")).structuredContent).toEqual({ days: 30, profiles: [] });

    const models = (await call("list_decision_models")).structuredContent;
    expect(models[0]).toMatchObject({ providerId: profile.version.content.providerId });
    expect(JSON.stringify(models)).not.toContain("apiKey");

    // Création : Catégories propres ; modèle de décision obligatoire et vérifié.
    const providerId = profile.version.content.providerId;
    const bad = await call("create_profile", {
      name: "X",
      providerId,
      model: "inconnu/modele",
      categories: [],
    });
    expect(bad.isError).toBe(true);
    const made = await call("create_profile", {
      name: "Proposé par Claude",
      providerId,
      model: profile.version.content.model,
      categories: [
        { id: "factures", name: "Factures", description: "Factures et reçus." },
        { id: "newsletters", name: "Newsletters", description: "Lettres d'information." },
      ],
      instructions: "Les reçus de carte bancaire sont des factures.",
    });
    expect(made.isError).toBeUndefined();
    const id = made.structuredContent.id as number;
    const updated = await call("update_profile", { id, threshold: 0.7 });
    expect(updated.structuredContent.version).toBe(2);
    const read = (await call("get_profile", { id })).structuredContent;
    expect(read.content).toMatchObject({
      threshold: 0.7,
      instructions: "Les reçus de carte bancaire sont des factures.",
    });

    // Aperçu sur la Boîte : rien n'est déplacé ni enregistré.
    await appendEmails(gm, a, "INBOX", [{ subject: "Facture EDF" }]);
    const preview = await call("preview_profile", { mailboxId: mailbox.id, profileId: profile.id, limit: 3 });
    expect(preview.structuredContent.items[0]).toMatchObject({ subject: "Facture EDF" });
    expect((await app.call("GET", "/api/decisions")).json).toEqual([]);

    // Journal, puis révocation.
    const events = (await app.call("GET", "/api/mcp")).json.events as {
      tool: string;
      ok: boolean;
      token: string;
    }[];
    expect(events.map((e) => e.tool)).toContain("create_profile");
    expect(events.find((e) => e.tool === "create_profile" && e.ok)?.token).toBe("Claude Desktop");
    await app.call("DELETE", `/api/mcp/tokens/${created.json.view.id}`);
    expect((await rpc(token, "ping")).status).toBe(401);
  }, 60_000);
});
