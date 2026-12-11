import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import { z } from "zod";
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

export function createApp({ version, dataDir, db, vault, providerClientFor }: AppOptions): Hono {
  const app = new Hono();
  const providers = new ProviderService(db, vault, providerClientFor);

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

  return app;
}
