import { expect, test } from "bun:test";
import { createApp } from "../src/app";

test("/api/health renvoie l'état, la version, la plateforme et le répertoire de données", async () => {
  const app = createApp({ version: "1.2.3", dataDir: "/data" });
  const res = await app.fetch(new Request("http://local/api/health"));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    status: "ok",
    version: "1.2.3",
    platform: process.platform,
    arch: process.arch,
    dataDir: "/data",
  });
});

test("une route inconnue de l'API répond 404", async () => {
  const app = createApp({ version: "1.2.3", dataDir: "/data" });
  const res = await app.fetch(new Request("http://local/api/inconnue"));
  expect(res.status).toBe(404);
});
