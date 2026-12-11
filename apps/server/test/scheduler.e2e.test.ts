// Binaire réel : la Planification déclenche seule un Passage (GreenMail + faux LLM), sans action manuelle.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { testImapConnection } from "../src/mailboxes/imap-connection";
import { MailboxService } from "../src/mailboxes/mailbox-service";
import { PassageService } from "../src/passages/passage-service";
import { ProfileService } from "../src/profiles/profile-service";
import { ProviderService } from "../src/providers/provider-service";
import { FileKeyStore } from "../src/secrets/file-key-store";
import { openSecretVault } from "../src/secrets/secret-vault";
import { Settings } from "../src/settings";
import { startFakeLlm } from "./support/fake-llm-server";
import {
  appendEmails,
  GREENMAIL_USER,
  type GreenMail,
  HAS_DOCKER,
  startGreenMail,
} from "./support/greenmail";

const workDir = mkdtempSync(join(tmpdir(), "mail-sorter-sched-e2e-"));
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
  "la Planification déclenche seule un Passage sur une Boîte planifiée",
  async () => {
    if (!gm) throw new Error("GreenMail absent");
    const fake = startFakeLlm({
      apiKey: "k",
      reply: JSON.stringify({ scores: { pro: 0.9 }, justification: "Pro." }),
      models: [
        {
          id: "m",
          architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          supported_parameters: ["tools"],
        },
      ],
    });
    const port = (() => {
      const p = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
      const n = p.port;
      p.stop(true);
      return n;
    })();
    const dataDir = join(workDir, "donnees");
    let proc: ReturnType<typeof Bun.spawn> | undefined;
    try {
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
      const profiles = new ProfileService(db, providers);
      const saved = await profiles.create("P", {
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
        user: GREENMAIL_USER.user,
        password: GREENMAIL_USER.password,
      });
      const mailboxes = new MailboxService(db, vault);
      const mailbox = mailboxes.create({
        name: "Planifiée",
        host: gm.host,
        port: gm.imapsPort,
        security: "tls",
        username: GREENMAIL_USER.user,
        password: GREENMAIL_USER.password,
        pinnedFingerprint: !probe.ok && probe.kind === "untrusted-certificate" ? probe.fingerprint : null,
      });
      // Toutes les 2 secondes, tick toutes les secondes : réglages faits dans l'application (base), pas au lancement.
      mailboxes.update(mailbox.id, { profileId: saved.profile.id, schedule: "*/2 * * * * *" });
      const activated = await new PassageService({ db, vault, mailboxes, profiles, providers }).activate(
        mailbox.id,
      );
      expect(activated.ok).toBe(true);
      db.run("UPDATE mailboxes SET last_slot_at = ? WHERE id = ?", [new Date().toISOString(), mailbox.id]);
      new Settings(db).set("scheduler.tickSeconds", 1);
      db.close();

      await appendEmails(gm, GREENMAIL_USER, "INBOX", [{ subject: "Planifié", messageId: "planifie@x.fr" }]);
      proc = Bun.spawn([binary, "--data-dir", dataDir, "--port", String(port)], {
        stdout: "pipe",
        stderr: "pipe",
      });

      let decided = 0;
      for (let i = 0; i < 60 && decided === 0; i++) {
        await Bun.sleep(250);
        // Le serveur verrouille la base au démarrage (copie et migrations) : un verrou pris = on réessaie.
        const ro = new Database(join(dataDir, "mail-sorter.sqlite"), { readonly: true });
        try {
          ro.exec("PRAGMA busy_timeout = 2000");
          decided =
            ro
              .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM decisions WHERE subject = 'Planifié'")
              .get()?.n ?? 0;
        } catch (error) {
          if (!String(error).includes("locked") && !String(error).includes("no such table")) throw error;
        } finally {
          ro.close();
        }
      }
      expect(decided).toBe(1);
      proc.kill("SIGTERM");
      expect(await proc.exited).toBe(0);
      const ro = new Database(join(dataDir, "mail-sorter.sqlite"), { readonly: true });
      const kinds = ro
        .query<{ kind: string; status: string }, []>("SELECT kind, status FROM jobs ORDER BY id")
        .all();
      ro.close();
      expect(kinds.some((j) => j.status === "done")).toBe(true);
    } finally {
      proc?.kill("SIGKILL");
      fake.stop();
    }
  },
  60_000,
);
