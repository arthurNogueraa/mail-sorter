import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { z } from "zod";
import { testImapConnection } from "./mailboxes/imap-connection";
import { MailboxService } from "./mailboxes/mailbox-service";
import type { ProviderClient, ProviderConnection } from "./providers/provider-client";
import { ProviderService } from "./providers/provider-service";
import type { SecretVault } from "./secrets/secret-vault";

export type AppOptions = {
  version: string;
  dataDir: string;
  db: Database;
  vault: SecretVault;
  providerClientFor?: (conn: ProviderConnection) => ProviderClient;
};

const providerInput = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(["openai-compatible", "anthropic"]),
  baseUrl: z.string().url().nullish(),
  apiKey: z.string().min(1),
});

const mailboxInput = z.object({
  name: z.string().trim().min(1),
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["tls", "starttls"]),
  username: z.string().min(1),
  password: z.string().min(1),
  pinnedFingerprint: z.string().nullish(),
  watchedFolders: z.array(z.string().min(1)).min(1).optional(),
  rootFolder: z.string().nullish(),
});

export function createApp({ version, dataDir, db, vault, providerClientFor }: AppOptions): Hono {
  const app = new Hono();
  const providers = new ProviderService(db, vault, providerClientFor);
  const mailboxes = new MailboxService(db, vault);

  app.get("/api/health", (c) =>
    c.json({ status: "ok", version, platform: process.platform, arch: process.arch, dataDir }),
  );

  app.get("/api/providers", (c) => c.json(providers.list()));
  app.post("/api/providers", async (c) => {
    const parsed = providerInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Fournisseur invalide", issues: parsed.error.issues }, 400);
    return c.json(providers.create(parsed.data), 201);
  });

  app.get("/api/providers/:id", (c) => {
    const p = providers.get(Number(c.req.param("id")));
    return p ? c.json(p) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.patch("/api/providers/:id", async (c) => {
    const parsed = providerInput
      .partial()
      .omit({ kind: true })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modification invalide", issues: parsed.error.issues }, 400);
    const p = providers.update(Number(c.req.param("id")), parsed.data);
    return p ? c.json(p) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.delete("/api/providers/:id", (c) =>
    providers.remove(Number(c.req.param("id")))
      ? c.body(null, 204)
      : c.json({ error: "Fournisseur introuvable" }, 404),
  );

  const modelBody = z.object({ model: z.string().min(1) });
  app.post("/api/providers/:id/test", async (c) => {
    const parsed = modelBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modèle à tester manquant" }, 400);
    const result = await providers.testCall(Number(c.req.param("id")), parsed.data.model);
    return result ? c.json(result) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.get("/api/providers/:id/models", async (c) => {
    const models = await providers.models(Number(c.req.param("id")));
    return models ? c.json(models) : c.json({ error: "Fournisseur introuvable" }, 404);
  });

  app.post("/api/providers/:id/models/validate", async (c) => {
    const parsed = modelBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modèle à valider manquant" }, 400);
    const result = await providers.validateModel(Number(c.req.param("id")), parsed.data.model);
    if (!result) return c.json({ error: "Fournisseur introuvable" }, 404);
    return result.ok ? c.json(result) : c.json(result, 422);
  });

  app.get("/api/mailboxes", (c) => c.json(mailboxes.list()));
  app.post("/api/mailboxes", async (c) => {
    const parsed = mailboxInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Boîte invalide", issues: parsed.error.issues }, 400);
    return c.json(mailboxes.create(parsed.data), 201);
  });
  app.post("/api/mailboxes/test", async (c) => {
    const parsed = mailboxInput.omit({ name: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Réglages invalides", issues: parsed.error.issues }, 400);
    const { username, ...rest } = parsed.data;
    return c.json(await testImapConnection({ ...rest, user: username }));
  });
  app.post("/api/mailboxes/:id/test", async (c) => {
    const result = await mailboxes.test(Number(c.req.param("id")));
    return result ? c.json(result) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.get("/api/mailboxes/:id", (c) => {
    const m = mailboxes.get(Number(c.req.param("id")));
    return m ? c.json(m) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.patch("/api/mailboxes/:id", async (c) => {
    const parsed = mailboxInput.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modification invalide", issues: parsed.error.issues }, 400);
    const m = mailboxes.update(Number(c.req.param("id")), parsed.data);
    return m ? c.json(m) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.delete("/api/mailboxes/:id", (c) =>
    mailboxes.remove(Number(c.req.param("id")))
      ? c.body(null, 204)
      : c.json({ error: "Boîte introuvable" }, 404),
  );

  return app;
}
