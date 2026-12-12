// Serveur IMAP de test (GreenMail en conteneur). Renvoie null si Docker est indisponible : les tests sont alors sautés.
import { connect } from "node:net";
import { connect as tlsConnect } from "node:tls";

export type GreenMail = { host: string; imapPort: number; imapsPort: number; stop(): void };
export const GREENMAIL_USER = { user: "alice@exemple.test", password: "mot-de-passe-alice" };
/** Comptes supplémentaires, un par test, pour isoler les boîtes. */
export const GREENMAIL_ACCOUNTS = [
  "bob",
  "carol",
  "dave",
  "erin",
  "frank",
  "grace",
  "heidi",
  "ivan",
  "judy",
  "mallory",
  "niaj",
  "olivia",
  "peggy",
  "rupert",
  "sybil",
  "trent",
  "ursula",
  "victor",
  "walter",
  "xavier",
].map((u) => ({
  user: `${u}@exemple.test`,
  password: `mot-de-passe-${u}`,
}));

function dockerAvailable(): boolean {
  try {
    return Bun.spawnSync(["docker", "info", "--format", "{{.ServerVersion}}"]).exitCode === 0;
  } catch {
    return false;
  }
}
export const HAS_DOCKER = dockerAvailable();

/** Attend la bannière « * OK » : Docker accepte le TCP avant que GreenMail soit prêt. */
async function waitForImapBanner(port: number, tls = false): Promise<void> {
  for (let i = 0; i < 150; i++) {
    const ok = await new Promise<boolean>((resolve) => {
      const s = tls
        ? tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false })
        : connect({ host: "127.0.0.1", port });
      s.setTimeout(1000, () => {
        s.destroy();
        resolve(false);
      });
      s.on("data", (d) => {
        s.destroy();
        resolve(d.toString().startsWith("* OK"));
      });
      s.on("error", () => resolve(false));
      s.on("close", () => resolve(false));
    });
    if (ok) return;
    await Bun.sleep(200);
  }
  throw new Error(`GreenMail ne répond pas sur le port ${port}`);
}

export async function startGreenMail(): Promise<GreenMail | null> {
  if (!HAS_DOCKER) return null;
  const name = `mail-sorter-greenmail-${process.pid}-${Date.now()}`;
  const opts = [
    "-Dgreenmail.setup.test.imap",
    "-Dgreenmail.setup.test.imaps",
    "-Dgreenmail.hostname=0.0.0.0",
    "-Dgreenmail.tls.keystore.file=/home/greenmail/greenmail.p12",
    "-Dgreenmail.tls.keystore.password=changeit",
    `-Dgreenmail.users=${[GREENMAIL_USER, ...GREENMAIL_ACCOUNTS]
      .map((a) => `${a.user.split("@")[0]}:${a.password}@${a.user.split("@")[1]}`)
      .join(",")}`,
    "-Dgreenmail.users.login=email",
  ].join(" ");
  const run = Bun.spawnSync([
    "docker",
    "run",
    "-d",
    "--rm",
    "--name",
    name,
    "-e",
    `GREENMAIL_OPTS=${opts}`,
    "-p",
    "127.0.0.1::3143",
    "-p",
    "127.0.0.1::3993",
    "greenmail/standalone:2.1.8",
  ]);
  if (run.exitCode !== 0) throw new Error(`GreenMail : ${run.stderr.toString()}`);
  const port = (p: number) =>
    Number(
      Bun.spawnSync(["docker", "port", name, `${p}/tcp`])
        .stdout.toString()
        .trim()
        .split(":")
        .pop(),
    );
  const gm = {
    host: "127.0.0.1",
    imapPort: port(3143),
    imapsPort: port(3993),
    stop: () => void Bun.spawnSync(["docker", "rm", "-f", name]),
  };
  await waitForImapBanner(gm.imapPort);
  await waitForImapBanner(gm.imapsPort, true);
  return gm;
}

export type TestEmail = {
  subject: string;
  from?: string;
  messageId?: string;
  text?: string;
  /** Date de réception sur le serveur (date interne IMAP), pour simuler un historique. */
  receivedAt?: Date;
};

/** Ouvre une session IMAP de test (sans vérification de certificat) pour préparer ou inspecter une boîte. */
export async function withImap<T>(
  gm: GreenMail,
  account: { user: string; password: string },
  fn: (client: import("imapflow").ImapFlow) => Promise<T>,
): Promise<T> {
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({
    host: gm.host,
    port: gm.imapPort,
    secure: false,
    auth: { user: account.user, pass: account.password },
    logger: false,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    // Certaines opérations (suppression de dossier) font fermer la connexion par GreenMail.
    await client.logout().catch(() => client.close());
  }
}

export function rawEmail(e: TestEmail, to: string): string {
  return [
    `From: ${e.from ?? "EDF <factures@edf.fr>"}`,
    `To: ${to}`,
    // En-tête encodé (RFC 2047), comme un vrai client mail : les accents sont préservés.
    `Subject: =?UTF-8?B?${Buffer.from(e.subject).toString("base64")}?=`,
    `Date: ${new Date("2026-12-10T08:30:00Z").toUTCString()}`,
    ...(e.messageId ? [`Message-ID: <${e.messageId}>`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    e.text ?? "Votre facture est disponible.",
    "",
  ].join("\r\n");
}

export async function appendEmails(
  gm: GreenMail,
  account: { user: string; password: string },
  folder: string,
  emails: TestEmail[],
): Promise<void> {
  await withImap(gm, account, async (c) => {
    for (const e of emails) await c.append(folder, rawEmail(e, account.user), [], e.receivedAt);
  });
}

/** Sujets des emails présents dans un dossier (vide si le dossier n'existe pas). */
export async function subjectsIn(
  gm: GreenMail,
  account: { user: string; password: string },
  folder: string,
): Promise<string[]> {
  return withImap(gm, account, async (c) => {
    const lock = await c.getMailboxLock(folder).catch(() => null);
    if (!lock) return [];
    try {
      const out: string[] = [];
      for await (const m of c.fetch("1:*", { envelope: true })) out.push(m.envelope?.subject ?? "");
      return out.sort();
    } catch {
      return [];
    } finally {
      lock.release();
    }
  });
}

export async function delimiterOf(
  gm: GreenMail,
  account: { user: string; password: string },
): Promise<string> {
  return withImap(
    gm,
    account,
    async (c) => (await c.list()).find((f) => f.path === "INBOX")?.delimiter ?? "/",
  );
}
