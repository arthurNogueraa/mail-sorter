// GreenMail pour les parcours navigateur (Node). null si Docker est indisponible.
import { spawnSync } from "node:child_process";
import { connect as tlsConnect } from "node:tls";
import { ImapFlow } from "imapflow";

export const GM_USER = { user: "alice@exemple.test", password: "mot-de-passe-alice" };
export type GreenMailE2E = { host: string; imapsPort: number; imapPort: number; stop(): void };

export const HAS_DOCKER = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"]).status === 0;

async function waitTls(port: number) {
  for (let i = 0; i < 150; i++) {
    const ok = await new Promise<boolean>((resolve) => {
      const s = tlsConnect({ host: "127.0.0.1", port, rejectUnauthorized: false });
      s.setTimeout(1000, () => {
        s.destroy();
        resolve(false);
      });
      s.on("data", (d) => {
        s.destroy();
        resolve(d.toString().startsWith("* OK"));
      });
      s.on("error", () => resolve(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("GreenMail ne répond pas");
}

export async function startGreenMail(folders: string[]): Promise<GreenMailE2E | null> {
  if (!HAS_DOCKER) return null;
  const name = `mail-sorter-pw-greenmail-${process.pid}-${Date.now()}`;
  const [local, domain] = GM_USER.user.split("@");
  const opts = [
    "-Dgreenmail.setup.test.imap",
    "-Dgreenmail.setup.test.imaps",
    "-Dgreenmail.hostname=0.0.0.0",
    "-Dgreenmail.tls.keystore.file=/home/greenmail/greenmail.p12",
    "-Dgreenmail.tls.keystore.password=changeit",
    `-Dgreenmail.users=${local}:${GM_USER.password}@${domain}`,
    "-Dgreenmail.users.login=email",
  ].join(" ");
  const run = spawnSync("docker", [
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
  if (run.status !== 0) throw new Error(run.stderr.toString());
  const port = (p: number) =>
    Number(
      spawnSync("docker", ["port", name, `${p}/tcp`])
        .stdout.toString()
        .trim()
        .split(":")
        .pop(),
    );
  const gm = {
    host: "127.0.0.1",
    imapPort: port(3143),
    imapsPort: port(3993),
    stop: () => void spawnSync("docker", ["rm", "-f", name]),
  };
  await waitTls(gm.imapsPort);
  const client = new ImapFlow({
    host: gm.host,
    port: gm.imapsPort,
    secure: true,
    tls: { rejectUnauthorized: false },
    auth: { user: GM_USER.user, pass: GM_USER.password },
    logger: false,
  });
  await client.connect();
  for (const f of folders) await client.mailboxCreate(f);
  await client.logout();
  return gm;
}

export async function appendE2E(gm: GreenMailE2E, folder: string, subjects: string[]): Promise<void> {
  const client = new ImapFlow({
    host: gm.host,
    port: gm.imapsPort,
    secure: true,
    tls: { rejectUnauthorized: false },
    auth: { user: GM_USER.user, pass: GM_USER.password },
    logger: false,
  });
  await client.connect();
  for (const subject of subjects) {
    const raw = [
      "From: EDF <factures@edf.fr>",
      `To: ${GM_USER.user}`,
      // En-tête encodé (RFC 2047), comme un vrai client mail : les accents sont préservés.
      `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
      `Message-ID: <${subject.replace(/\W/g, "")}-${Date.now()}@edf.fr>`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Votre facture est disponible.",
      "",
    ].join("\r\n");
    await client.append(folder, raw);
  }
  await client.logout();
}

export async function subjectsE2E(gm: GreenMailE2E, folder: string): Promise<string[]> {
  const client = new ImapFlow({
    host: gm.host,
    port: gm.imapsPort,
    secure: true,
    tls: { rejectUnauthorized: false },
    auth: { user: GM_USER.user, pass: GM_USER.password },
    logger: false,
  });
  await client.connect();
  try {
    const lock = await client.getMailboxLock(folder).catch(() => null);
    if (!lock) return [];
    try {
      const out: string[] = [];
      for await (const m of client.fetch("1:*", { envelope: true })) out.push(m.envelope?.subject ?? "");
      return out.sort();
    } finally {
      lock.release();
    }
  } finally {
    await client.logout();
  }
}
