import { afterEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

const PASSWORD = "mot-de-passe-imap-tres-secret";
const base = {
  name: "Perso",
  host: "imap.exemple.test",
  port: 993,
  security: "tls",
  username: "moi@exemple.test",
  password: PASSWORD,
};

describe("API des Boîtes", () => {
  test("crée une Boîte : INBOX surveillé par défaut, pas de Dossier racine, mot de passe jamais renvoyé", async () => {
    app = await startSignedInApp();
    const created = await app.call("POST", "/api/mailboxes", base);
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({
      name: "Perso",
      host: "imap.exemple.test",
      port: 993,
      security: "tls",
      username: "moi@exemple.test",
      pinnedFingerprint: null,
      watchedFolders: ["INBOX"],
      rootFolder: null,
      password: { status: "ok", masked: "••••" },
      state: { status: "active" },
    });
    expect(created.text).not.toContain(PASSWORD);
    expect((await app.call("GET", "/api/mailboxes")).text).not.toContain(PASSWORD);
  });

  test("modifie Dossiers surveillés, Dossier racine et mot de passe, puis supprime la Boîte et son secret", async () => {
    app = await startSignedInApp();
    const { json: m } = await app.call("POST", "/api/mailboxes", base);
    const patched = await app.call("PATCH", `/api/mailboxes/${m.id}`, {
      watchedFolders: ["INBOX", "Été à trier"],
      rootFolder: "Tri",
      password: "nouveau-mot-de-passe",
    });
    expect(patched.status).toBe(200);
    expect(patched.json).toMatchObject({ watchedFolders: ["INBOX", "Été à trier"], rootFolder: "Tri" });
    expect(patched.text).not.toContain("nouveau-mot-de-passe");

    expect((await app.call("DELETE", `/api/mailboxes/${m.id}`)).status).toBe(204);
    expect((await app.call("GET", `/api/mailboxes/${m.id}`)).status).toBe(404);
  });

  test.each([
    ["port hors limites", { port: 70000 }],
    ["sécurité en clair", { security: "none" }],
    ["sans mot de passe", { password: "" }],
    ["Dossiers surveillés vides", { watchedFolders: [] }],
  ])("refuse une Boîte invalide : %s", async (_label, override) => {
    app = await startSignedInApp();
    expect((await app.call("POST", "/api/mailboxes", { ...base, ...override })).status).toBe(400);
  });

  test("clé maîtresse perdue : la Boîte est en pause jusqu'à la ressaisie du mot de passe", async () => {
    app = await startSignedInApp();
    const { json: m } = await app.call("POST", "/api/mailboxes", base);
    rmSync(join(app.dataDir, "master.key"));
    app.restart();

    const paused = await app.call("GET", `/api/mailboxes/${m.id}`);
    expect(paused.json.state).toEqual({ status: "paused", reason: "Identifiants à ressaisir." });
    expect(paused.json.password.status).toBe("needs-reentry");

    await app.call("PATCH", `/api/mailboxes/${m.id}`, { password: "ressaisi" });
    expect((await app.call("GET", `/api/mailboxes/${m.id}`)).json.state).toEqual({ status: "active" });
  });
});
