import { afterEach, expect, test } from "bun:test";
import { startSignedInApp, startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

test("/api/health renvoie l'état, la version, la plateforme et le répertoire de données", async () => {
  app = startTestApp();
  const res = await app.call("GET", "/api/health");
  expect(res.status).toBe(200);
  expect(res.json).toEqual({
    status: "ok",
    version: "1.2.3",
    platform: process.platform,
    arch: process.arch,
    dataDir: app.dataDir,
  });
});

test("une route inconnue de l'API répond 404 une fois connecté, 401 sinon", async () => {
  app = await startSignedInApp();
  expect((await app.call("GET", "/api/inconnue")).status).toBe(404);
  expect((await app.call("GET", "/api/inconnue", undefined, { anonymous: true })).status).toBe(401);
});
