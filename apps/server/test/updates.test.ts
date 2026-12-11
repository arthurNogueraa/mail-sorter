import { afterEach, describe, expect, test } from "bun:test";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
let github: ReturnType<typeof startGithub> | undefined;
afterEach(() => {
  app?.close();
  github?.stop();
});
const DAY = 86_400_000;

/** Faux GitHub : dernière Release publiée d'un dépôt. */
function startGithub(tag = "v1.3.0") {
  const requests: { path: string; userAgent: string | null }[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const url = new URL(req.url);
      requests.push({ path: url.pathname, userAgent: req.headers.get("user-agent") });
      if (url.pathname !== "/repos/acme/mail-sorter/releases/latest")
        return new Response("{}", { status: 404 });
      return Response.json({
        tag_name: tag,
        html_url: `https://github.com/acme/mail-sorter/releases/tag/${tag}`,
        published_at: "2026-12-10T09:00:00Z",
      });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, requests, stop: () => server.stop(true) };
}

describe("nouvelles versions", () => {
  test("une version plus récente est signalée, avec le lien vers ses notes ; au plus une vérification par jour", async () => {
    github = startGithub();
    app = await startSignedInApp({ releases: { repository: "acme/mail-sorter", apiBase: github.url } });
    await app.background();
    expect((await app.call("GET", "/api/updates")).json).toEqual({
      current: "1.2.3",
      enabled: true,
      checkable: true,
      available: true,
      latest: {
        version: "1.3.0",
        url: "https://github.com/acme/mail-sorter/releases/tag/v1.3.0",
        publishedAt: "2026-12-10T09:00:00Z",
      },
      checkedAt: "2026-12-11T10:00:00.000Z",
    });
    // Seule information envoyée : l'en-tête User-Agent, imposé par l'API GitHub.
    expect(github.requests[0]?.userAgent).toBe("mail-sorter/1.2.3");
    await app.background();
    app.advanceClock(DAY / 2);
    await app.background();
    expect(github.requests).toHaveLength(1);
    app.advanceClock(DAY);
    await app.background();
    expect(github.requests).toHaveLength(2);
  });

  test("même version ou plus ancienne : rien à signaler", async () => {
    github = startGithub("v1.2.3");
    app = await startSignedInApp({ releases: { repository: "acme/mail-sorter", apiBase: github.url } });
    await app.call("POST", "/api/updates/check");
    expect((await app.call("GET", "/api/updates")).json).toMatchObject({
      available: false,
      latest: { version: "1.2.3" },
    });
  });

  test("vérification désactivable dans Réglages : aucune requête", async () => {
    github = startGithub();
    app = await startSignedInApp({ releases: { repository: "acme/mail-sorter", apiBase: github.url } });
    expect((await app.call("PUT", "/api/settings/updates", { enabled: false })).json).toEqual({
      enabled: false,
    });
    await app.background();
    await app.call("POST", "/api/updates/check");
    expect(github.requests).toHaveLength(0);
    expect((await app.call("GET", "/api/updates")).json).toMatchObject({ enabled: false, available: false });
  });

  test("version de développement (dépôt inconnu) : vérification indisponible", async () => {
    app = await startSignedInApp();
    await app.background();
    expect((await app.call("GET", "/api/updates")).json).toMatchObject({
      checkable: false,
      available: false,
      latest: null,
    });
  });
});
