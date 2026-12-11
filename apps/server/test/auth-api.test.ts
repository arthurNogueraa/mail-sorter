import { afterEach, describe, expect, test } from "bun:test";
import { totpAt } from "../src/auth/totp";
import { startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

describe("premier lancement", () => {
  test("sans compte admin, la configuration est requise et le bon code de configuration est exigé", async () => {
    app = startTestApp();
    expect(app.setupCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect((await app.call("GET", "/api/auth/status")).json).toMatchObject({
      setupRequired: true,
      authenticated: false,
    });

    const wrong = await app.call("POST", "/api/auth/setup", {
      setupCode: "AAAA-BBBB-CCCC",
      password: app.PASSWORD,
    });
    expect(wrong.status).toBe(403);

    const ok = await app.signIn();
    expect(ok.status).toBe(201);
    expect((await app.call("GET", "/api/auth/status")).json).toMatchObject({
      setupRequired: false,
      authenticated: true,
    });
    const again = await app.call("POST", "/api/auth/setup", {
      setupCode: app.setupCode,
      password: app.PASSWORD,
    });
    expect(again.status).toBe(409);
  });

  test("refuse un mot de passe admin trop court (12 caractères minimum)", async () => {
    app = startTestApp();
    const res = await app.call("POST", "/api/auth/setup", { setupCode: app.setupCode, password: "court" });
    expect(res.status).toBe(400);
  });
});

describe("protection de l'API", () => {
  test("sans session, les routes /api répondent 401 ; la santé et le statut restent publics", async () => {
    app = startTestApp();
    expect((await app.call("GET", "/api/providers")).status).toBe(401);
    expect((await app.call("GET", "/api/mailboxes")).status).toBe(401);
    expect((await app.call("POST", "/api/mailboxes/test", {})).status).toBe(401);
    expect((await app.call("GET", "/api/health")).status).toBe(200);
    expect((await app.call("GET", "/api/auth/status")).status).toBe(200);

    await app.signIn();
    expect((await app.call("GET", "/api/providers")).status).toBe(200);
    expect((await app.call("GET", "/api/providers", undefined, { anonymous: true })).status).toBe(401);
  });
});

const DAY = 24 * 3600 * 1000;

describe("connexion et session", () => {
  test("login : mauvais mot de passe refusé, cookie HttpOnly/SameSite de 30 jours, déconnexion", async () => {
    app = startTestApp();
    await app.signIn();
    app.forgetCookie();

    expect((await app.call("POST", "/api/auth/login", { password: "pas-le-bon-mot-de-passe" })).status).toBe(
      401,
    );
    const ok = await app.call("POST", "/api/auth/login", { password: app.PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.setCookie).toContain("HttpOnly");
    expect(ok.setCookie).toContain("SameSite=Lax");
    expect(ok.setCookie).toContain("Path=/");
    expect(ok.setCookie).toContain("Max-Age=2592000");
    expect(ok.setCookie).not.toContain("Secure");
    expect((await app.call("GET", "/api/auth/status")).json.authenticated).toBe(true);

    expect((await app.call("POST", "/api/auth/logout")).status).toBe(204);
    expect((await app.call("GET", "/api/auth/status")).json.authenticated).toBe(false);
  });

  test("la session dure 30 jours glissants : prolongée à chaque usage, expirée après 30 jours d'inactivité", async () => {
    app = startTestApp();
    await app.signIn();
    app.advanceClock(29 * DAY);
    expect((await app.call("GET", "/api/providers")).status).toBe(200);
    app.advanceClock(29 * DAY);
    expect((await app.call("GET", "/api/providers")).status).toBe(200);
    app.advanceClock(31 * DAY);
    expect((await app.call("GET", "/api/providers")).status).toBe(401);
  });
});

describe("limitation des tentatives", () => {
  test("après 5 échecs, même le bon mot de passe est refusé 15 minutes (429 + Retry-After)", async () => {
    app = startTestApp();
    await app.signIn();
    app.forgetCookie();
    for (let i = 0; i < 5; i++) {
      expect((await app.call("POST", "/api/auth/login", { password: "mauvais-mot-de-passe" })).status).toBe(
        401,
      );
    }
    const blocked = await app.call("POST", "/api/auth/login", { password: app.PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.json.retryAfterSeconds).toBeGreaterThan(0);

    app.advanceClock(15 * 60 * 1000 + 1);
    expect((await app.call("POST", "/api/auth/login", { password: app.PASSWORD })).status).toBe(200);
  });

  test("les essais de code de configuration sont limités de la même façon", async () => {
    app = startTestApp();
    for (let i = 0; i < 5; i++) {
      await app.call("POST", "/api/auth/setup", { setupCode: "AAAA-BBBB-CCCC", password: app.PASSWORD });
    }
    expect(
      (await app.call("POST", "/api/auth/setup", { setupCode: app.setupCode, password: app.PASSWORD }))
        .status,
    ).toBe(429);
  });
});

describe("proxy de confiance et transport", () => {
  const viaProxy = (ip: string) => ({ headers: { "x-forwarded-proto": "https", "x-forwarded-for": ip } });

  test("X-Forwarded-* ignorés tant que le proxy n'est pas déclaré de confiance ; ensuite cookie Secure", async () => {
    app = startTestApp();
    await app.signIn();
    const before = await app.call(
      "POST",
      "/api/auth/login",
      { password: app.PASSWORD },
      viaProxy("203.0.113.7"),
    );
    expect(before.setCookie).not.toContain("Secure");

    expect((await app.call("PUT", "/api/settings/security", { trustProxy: true })).status).toBe(200);
    const after = await app.call(
      "POST",
      "/api/auth/login",
      { password: app.PASSWORD },
      viaProxy("203.0.113.7"),
    );
    expect(after.setCookie).toContain("Secure");
  });

  test("derrière un proxy de confiance, les tentatives sont comptées par adresse client", async () => {
    app = startTestApp();
    await app.signIn();
    await app.call("PUT", "/api/settings/security", { trustProxy: true });
    app.forgetCookie();
    for (let i = 0; i < 5; i++) {
      await app.call(
        "POST",
        "/api/auth/login",
        { password: "mauvais-mot-de-passe" },
        viaProxy("198.51.100.1"),
      );
    }
    expect(
      (await app.call("POST", "/api/auth/login", { password: app.PASSWORD }, viaProxy("198.51.100.1")))
        .status,
    ).toBe(429);
    expect(
      (await app.call("POST", "/api/auth/login", { password: app.PASSWORD }, viaProxy("198.51.100.2")))
        .status,
    ).toBe(200);
  });

  test("le statut signale un accès HTTP hors localhost", async () => {
    app = startTestApp();
    expect((await app.call("GET", "/api/auth/status")).json.insecureTransport).toBe(false);
    const remote = await app.call("GET", "/api/auth/status", undefined, {
      origin: "http://mail.exemple.test",
    });
    expect(remote.json.insecureTransport).toBe(true);
    const https = await app.call("GET", "/api/auth/status", undefined, {
      origin: "https://mail.exemple.test",
    });
    expect(https.json.insecureTransport).toBe(false);
  });
});

describe("double authentification TOTP", () => {
  test("activée après confirmation d'un code, exigée au login, désactivable avec le mot de passe", async () => {
    app = startTestApp();
    await app.signIn();

    const setup = await app.call("POST", "/api/auth/totp/setup");
    expect(setup.status).toBe(200);
    const secret: string = setup.json.secret;
    expect(setup.json.otpauthUrl).toStartWith("otpauth://totp/");

    expect((await app.call("POST", "/api/auth/totp/enable", { code: "000000" })).status).toBe(400);
    expect(
      (await app.call("POST", "/api/auth/totp/enable", { code: totpAt(secret, app.now()) })).status,
    ).toBe(200);
    expect((await app.call("GET", "/api/auth/status")).json.totpEnabled).toBe(true);

    app.forgetCookie();
    const noCode = await app.call("POST", "/api/auth/login", { password: app.PASSWORD });
    expect(noCode.status).toBe(401);
    expect(noCode.json.totpRequired).toBe(true);
    const withCode = await app.call("POST", "/api/auth/login", {
      password: app.PASSWORD,
      totp: totpAt(secret, app.now()),
    });
    expect(withCode.status).toBe(200);

    expect((await app.call("DELETE", "/api/auth/totp", { password: "mauvais" })).status).toBe(401);
    expect((await app.call("DELETE", "/api/auth/totp", { password: app.PASSWORD })).status).toBe(204);
    app.forgetCookie();
    expect((await app.call("POST", "/api/auth/login", { password: app.PASSWORD })).status).toBe(200);
  });
});
