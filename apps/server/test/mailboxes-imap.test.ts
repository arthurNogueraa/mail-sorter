import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { GREENMAIL_USER, type GreenMail, HAS_DOCKER, startGreenMail } from "./support/greenmail";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let gm: GreenMail | null = null;
beforeAll(async () => {
  gm = await startGreenMail();
}, 60_000);
afterAll(() => gm?.stop());

function server(): GreenMail {
  if (!gm) throw new Error("GreenMail n'a pas démarré");
  return gm;
}

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

describe.skipIf(!HAS_DOCKER)("API des Boîtes contre un vrai serveur IMAP (GreenMail)", () => {
  test("tester des réglages non enregistrés renvoie l'empreinte à épingler, puis les dossiers une fois épinglée", async () => {
    app = await startSignedInApp();
    const settings = {
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      username: GREENMAIL_USER.user,
      password: GREENMAIL_USER.password,
    };
    const first = await app.call("POST", "/api/mailboxes/test", settings);
    expect(first.status).toBe(200);
    expect(first.json.kind).toBe("untrusted-certificate");

    const second = await app.call("POST", "/api/mailboxes/test", {
      ...settings,
      pinnedFingerprint: first.json.fingerprint,
    });
    expect(second.json.ok).toBe(true);
    expect(second.json.folders.map((f: { path: string }) => f.path)).toContain("INBOX");
    expect(second.text).not.toContain(GREENMAIL_USER.password);
  }, 30_000);

  test("tester une Boîte enregistrée utilise son mot de passe stocké et son empreinte épinglée", async () => {
    app = await startSignedInApp();
    const probe = await app.call("POST", "/api/mailboxes/test", {
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      username: GREENMAIL_USER.user,
      password: GREENMAIL_USER.password,
    });
    const { json: m } = await app.call("POST", "/api/mailboxes", {
      name: "Test",
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      username: GREENMAIL_USER.user,
      password: GREENMAIL_USER.password,
      pinnedFingerprint: probe.json.fingerprint,
    });
    const res = await app.call("POST", `/api/mailboxes/${m.id}/test`);
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.capabilities).toContain("MOVE");
  }, 30_000);
});
