// Serveur IMAP de test (GreenMail en conteneur). Renvoie null si Docker est indisponible : les tests sont alors sautés.
import { connect } from "node:net";
import { connect as tlsConnect } from "node:tls";

export type GreenMail = { host: string; imapPort: number; imapsPort: number; stop(): void };
export const GREENMAIL_USER = { user: "alice@exemple.test", password: "mot-de-passe-alice" };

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
    `-Dgreenmail.users=${GREENMAIL_USER.user.split("@")[0]}:${GREENMAIL_USER.password}@${GREENMAIL_USER.user.split("@")[1]}`,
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
