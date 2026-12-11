import { Hono } from "hono";

export type AppOptions = { version: string; dataDir: string };

export function createApp({ version, dataDir }: AppOptions): Hono {
  const app = new Hono();
  app.get("/api/health", (c) =>
    c.json({ status: "ok", version, platform: process.platform, arch: process.arch, dataDir }),
  );
  return app;
}
