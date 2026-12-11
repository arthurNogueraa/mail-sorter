// Binaire réel : activer une Boîte puis lancer un Passage depuis le terminal (GreenMail + faux LLM).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { testImapConnection } from "../src/mailboxes/imap-connection";
import { MailboxService } from "../src/mailboxes/mailbox-service";
import { ProfileService } from "../src/profiles/profile-service";
import { ProviderService } from "../src/providers/provider-service";
import { FileKeyStore } from "../src/secrets/file-key-store";
import { openSecretVault } from "../src/secrets/secret-vault";
import { startFakeLlm } from "./support/fake-llm-server";
import {
  appendEmails,
  GREENMAIL_ACCOUNTS,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
} from "./support/greenmail";

const workDir = mkdtempSync(join(tmpdir(), "mail-sorter-passage-cli-"));
const binary = join(workDir, "mail-sorter");
let gm: GreenMail | null = null;

beforeAll(async () => {
  if (!HAS_DOCKER) return;
  const build = Bun.spawnSync(["bun", "build", "--compile", "./src/main.ts", "--outfile", binary], {
    cwd: join(import.meta.dir, ".."),
  });
  if (build.exitCode !== 0) throw new Error(build.stderr.toString());
  gm = await startGreenMail();
}, 90_000);
afterAll(() => {
  gm?.stop();
  rmSync(workDir, { recursive: true, force: true });
});

test.skipIf(!HAS_DOCKER)(
  "mailboxes activate puis passage : résumé du Passage dans le terminal",
  async () => {
    if (!gm) throw new Error("GreenMail absent");
    const account = GREENMAIL_ACCOUNTS[5] as { user: string; password: string };
    const fake = startFakeLlm({
      apiKey: "k",
      reply: JSON.stringify({ scores: { pro: 0.9 }, justification: "Pro." }),
      models: [
        {
          id: "m",
          architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          supported_parameters: ["structured_outputs"],
        },
      ],
    });
    try {
      const dataDir = join(workDir, "donnees");
      expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
      const { db } = openDatabase(dataDir, { appVersion: "0.0.0", migrations });
      const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
      const providers = new ProviderService(db, vault);
      const provider = providers.create({
        name: "OR",
        kind: "openai-compatible",
        baseUrl: `${fake.url}/v1`,
        apiKey: "k",
      });
      const saved = await new ProfileService(db, providers).create("P", {
        providerId: provider.id,
        model: "m",
        fallback: null,
        temperature: 0,
        input: DEFAULT_INPUT_SETTINGS,
        instructions: "",
        masking: false,
        threshold: 0.6,
        strategy: DEFAULT_STRATEGY,
        categories: [{ id: "pro", name: "Pro", description: "Travail.", parentId: null }],
      });
      if (!saved.ok) throw new Error("Profil non créé");
      const probe = await testImapConnection({
        host: gm.host,
        port: gm.imapsPort,
        security: "tls",
        user: account.user,
        password: account.password,
      });
      const fingerprint = !probe.ok && probe.kind === "untrusted-certificate" ? probe.fingerprint : null;
      const mailboxes = new MailboxService(db, vault);
      const mailbox = mailboxes.create({
        name: "CLI",
        host: gm.host,
        port: gm.imapsPort,
        security: "tls",
        username: account.user,
        password: account.password,
        pinnedFingerprint: fingerprint,
      });
      mailboxes.update(mailbox.id, { profileId: saved.profile.id });
      db.close();

      const run = async (...args: string[]) => {
        const p = Bun.spawn([binary, ...args, "--data-dir", dataDir], { stdout: "pipe", stderr: "pipe" });
        const code = await p.exited;
        return { code, out: (await new Response(p.stdout).text()) + (await new Response(p.stderr).text()) };
      };
      const act = await run("mailboxes", "activate", String(mailbox.id));
      expect(act.code).toBe(0);
      expect(act.out).toContain("Mode simulation");

      await appendEmails(gm, account, "INBOX", [{ subject: "Devis", messageId: "devis@acme.io" }]);
      const pass = await run("mailboxes", "passage", String(mailbox.id));
      expect(pass.code).toBe(0);
      expect(pass.out).toContain("1 classé(s)");
      expect(pass.out).toContain("Devis");
      expect(pass.out).toContain("Pro");
    } finally {
      fake.stop();
    }
  },
  60_000,
);
