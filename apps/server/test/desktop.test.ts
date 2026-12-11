import { afterEach, describe, expect, test } from "bun:test";
import { startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());
const TOKEN = "a".repeat(64);

describe("app installée : jeton de session à la place du compte admin", () => {
  test("toute requête sans le jeton est refusée ; la webview l'échange une seule fois contre un cookie", async () => {
    app = startTestApp({ desktopToken: TOKEN });
    expect(app.setupCode).toBeNull();
    expect((await app.call("GET", "/api/providers")).status).toBe(403);
    expect((await app.call("GET", "/api/health")).status).toBe(403);
    expect((await app.call("GET", "/__desktop/session?token=mauvais")).status).toBe(403);

    const session = await app.call("GET", `/__desktop/session?token=${TOKEN}`);
    expect(session.status).toBe(302);
    expect(session.setCookie).toMatch(/ms_desktop=[^;]+;.*HttpOnly/i);
    expect(session.setCookie).toMatch(/SameSite=Strict/i);
    // Usage unique : rejouer l'adresse (historique, journaux) ne donne rien.
    expect(
      (await app.call("GET", `/__desktop/session?token=${TOKEN}`, undefined, { anonymous: true })).status,
    ).toBe(403);

    expect((await app.call("GET", "/api/auth/status")).json).toMatchObject({
      authenticated: true,
      desktop: true,
      setupRequired: false,
    });
    expect((await app.call("GET", "/api/providers")).status).toBe(200);
    // Pas de compte admin : l'étape « Compte » de l'assistant est faite d'office.
    expect((await app.call("GET", "/api/onboarding")).json.steps[0]).toMatchObject({
      id: "account",
      status: "done",
    });
  });

  test("hôte autre que 127.0.0.1 ou localhost refusé (protection contre le DNS rebinding)", async () => {
    app = startTestApp({ desktopToken: TOKEN });
    await app.call("GET", `/__desktop/session?token=${TOKEN}`);
    expect(
      (await app.call("GET", "/api/providers", undefined, { origin: "http://evil.example" })).status,
    ).toBe(403);
    expect(
      (await app.call("GET", "/api/providers", undefined, { origin: "http://127.0.0.1:4810" })).status,
    ).toBe(200);
  });

  test("opérations sensibles sans mot de passe (la session du système protège l'app)", async () => {
    app = startTestApp({ desktopToken: TOKEN });
    await app.call("GET", `/__desktop/session?token=${TOKEN}`);
    expect((await app.call("POST", "/api/security/rotate-key", {})).json).toEqual({ ok: true });
    const backup = await app.download("/api/backup", { passphrase: "une phrase de passe longue" });
    expect(backup.status).toBe(200);
  });

  test("arrêt demandé par la coquille avec le jeton en en-tête", async () => {
    app = startTestApp({ desktopToken: TOKEN });
    expect((await app.call("POST", "/__desktop/shutdown", undefined, { anonymous: true })).status).toBe(403);
    const r = await app.call("POST", "/__desktop/shutdown", undefined, {
      anonymous: true,
      headers: { "x-desktop-token": TOKEN },
    });
    expect(r.status).toBe(202);
    // L'arrêt part juste après la réponse, pour que la coquille la reçoive.
    await Bun.sleep(30);
    expect(app.shutdownRequested()).toBe(true);
  });
});
