import { afterEach, describe, expect, test } from "bun:test";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";
import { startSignedInApp, startTestApp } from "./support/test-app";

type App = ReturnType<typeof startTestApp>;
const apps: App[] = [];
let fake: FakeLlm | undefined;
afterEach(() => {
  for (const a of apps.splice(0)) a.close();
  fake?.stop();
});
const PASSPHRASE = "phrase de passe de sauvegarde";

async function source() {
  fake = startFakeLlm({ apiKey: "sk-cle-1234", models: [] });
  const a = await startSignedInApp();
  apps.push(a);
  const { json: provider } = await a.call("POST", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-cle-1234",
  });
  await a.call("PUT", "/api/settings/general", { timezone: "America/Montreal" });
  return { a, provider };
}

describe("sauvegarde complète par l'API", () => {
  test("export protégé par le mot de passe admin, puis restauration sur une installation vierge avec le code de configuration", async () => {
    const { a, provider } = await source();
    expect((await a.download("/api/backup", { password: "faux", passphrase: PASSPHRASE })).status).toBe(403);
    expect((await a.download("/api/backup", { password: a.PASSWORD, passphrase: "court" })).status).toBe(400);
    const backup = await a.download("/api/backup", { password: a.PASSWORD, passphrase: PASSPHRASE });
    expect(backup.status).toBe(200);
    expect(backup.headers.get("content-disposition")).toMatch(
      /attachment; filename="mail-sorter-\d{12}\.msbackup"/,
    );

    const fresh = startTestApp();
    apps.push(fresh);
    const form = (extra: Record<string, string>) => {
      const f = new FormData();
      f.set("file", new File([backup.bytes], "s.msbackup"));
      f.set("passphrase", PASSPHRASE);
      for (const [k, v] of Object.entries(extra)) f.set(k, v);
      return f;
    };
    expect((await fresh.callForm("/api/backup/restore", form({ setupCode: "AAAA-BBBB-CCCC" }))).status).toBe(
      403,
    );
    const restored = await fresh.callForm("/api/backup/restore", form({ setupCode: fresh.setupCode ?? "" }));
    expect(restored.status).toBe(200);
    expect(restored.json).toMatchObject({ ok: true, appVersion: "1.2.3", secrets: 1 });

    // Le compte admin de la sauvegarde : connexion avec son mot de passe ; le code de configuration ne sert plus.
    expect((await fresh.call("GET", "/api/auth/status")).json).toMatchObject({ setupRequired: false });
    expect((await fresh.call("POST", "/api/auth/login", { password: fresh.PASSWORD })).status).toBe(200);
    expect((await fresh.call("GET", "/api/settings/general")).json.timezone).toBe("America/Montreal");
    // La clé d'API a été re-chiffrée par la clé locale : l'appel au Fournisseur fonctionne.
    expect((await fresh.call("GET", `/api/providers/${provider.id}/models`)).status).toBe(200);
  });

  test("restauration sur une installation en service : session et mot de passe exigés, sessions fermées ensuite", async () => {
    const { a } = await source();
    const backup = await a.download("/api/backup", { password: a.PASSWORD, passphrase: PASSPHRASE });
    const f = new FormData();
    f.set("file", new File([backup.bytes], "s.msbackup"));
    f.set("passphrase", PASSPHRASE);
    f.set("password", "faux");
    expect((await a.callForm("/api/backup/restore", f)).status).toBe(403);
    f.set("password", a.PASSWORD);
    expect((await a.callForm("/api/backup/restore", f)).status).toBe(200);
    expect((await a.call("GET", "/api/providers")).status).toBe(401);
  });

  test("rotation de la clé maîtresse depuis les réglages : les secrets restent lisibles", async () => {
    const { a, provider } = await source();
    expect((await a.call("POST", "/api/security/rotate-key", { password: "faux" })).status).toBe(403);
    expect((await a.call("POST", "/api/security/rotate-key", { password: a.PASSWORD })).json).toEqual({
      ok: true,
    });
    expect((await a.call("GET", `/api/providers/${provider.id}/models`)).status).toBe(200);
    a.restart();
    await a.call("POST", "/api/auth/login", { password: a.PASSWORD });
    expect((await a.call("GET", `/api/providers/${provider.id}/models`)).status).toBe(200);
  });
});
