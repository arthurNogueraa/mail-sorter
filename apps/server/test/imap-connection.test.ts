import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ImapFlow } from "imapflow";
import { testImapConnection } from "../src/mailboxes/imap-connection";
import { GREENMAIL_USER, type GreenMail, HAS_DOCKER, startGreenMail } from "./support/greenmail";

if (!HAS_DOCKER) console.warn("Docker indisponible : tests IMAP (GreenMail) sautés.");

let gm: GreenMail | null = null;
beforeAll(async () => {
  gm = await startGreenMail();
  if (!gm) return;
  // Préparation : un dossier accentué, créé directement sur le serveur de test.
  const fixture = new ImapFlow({
    host: gm.host,
    port: gm.imapPort,
    secure: false,
    auth: { user: GREENMAIL_USER.user, pass: GREENMAIL_USER.password },
    logger: false,
  });
  await fixture.connect();
  await fixture.mailboxCreate("Été à trier");
  await fixture.logout();
}, 60_000);

async function pinned() {
  const first = await testImapConnection({
    host: server().host,
    port: server().imapsPort,
    security: "tls",
    ...GREENMAIL_USER,
  });
  if (!first.ok && first.kind === "untrusted-certificate") return first.fingerprint;
  throw new Error("certificat attendu non reconnu");
}
afterAll(() => gm?.stop());

function server(): GreenMail {
  if (!gm) throw new Error("GreenMail n'a pas démarré");
  return gm;
}

describe.skipIf(!HAS_DOCKER)("connexion IMAP (GreenMail)", () => {
  test("refuse un certificat auto-signé non épinglé et fournit son empreinte SHA-256", async () => {
    const result = await testImapConnection({
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      ...GREENMAIL_USER,
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind).toBe("untrusted-certificate");
    if (!result.ok && result.kind === "untrusted-certificate") {
      expect(result.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }
  }, 30_000);

  test("avec l'empreinte épinglée : connexion réussie, capacités et dossiers (accents compris)", async () => {
    const result = await testImapConnection({
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      ...GREENMAIL_USER,
      pinnedFingerprint: await pinned(),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.capabilities).toContain("IMAP4REV1");
      expect(result.folders.map((f) => f.path)).toEqual(expect.arrayContaining(["INBOX", "Été à trier"]));
      expect(result.folders.every((f) => typeof f.delimiter === "string" && f.delimiter.length === 1)).toBe(
        true,
      );
    }
  }, 30_000);

  test("un mauvais mot de passe donne « identifiants refusés »", async () => {
    const result = await testImapConnection({
      host: server().host,
      port: server().imapsPort,
      security: "tls",
      user: GREENMAIL_USER.user,
      password: "faux",
      pinnedFingerprint: await pinned(),
    });
    expect(result).toEqual({ ok: false, kind: "auth", error: "Identifiants refusés par le serveur IMAP." });
  }, 30_000);

  test("STARTTLS : un serveur qui ne le propose pas est refusé, sans envoyer le mot de passe", async () => {
    const result = await testImapConnection({
      host: server().host,
      port: server().imapPort,
      security: "starttls",
      ...GREENMAIL_USER,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.kind).toBe("no-tls");
  }, 30_000);
});
