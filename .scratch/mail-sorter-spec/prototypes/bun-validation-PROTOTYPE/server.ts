// PROTOTYPE JETABLE : un seul binaire = API Hono + UI React embarquée + SQLite + IMAP.
import { Hono } from "hono";
import { ImapFlow } from "imapflow";
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import index from "./index.html";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined; };
const dataDir = arg("--data-dir") ?? "./data-PROTOTYPE";
const imapFile = arg("--imap");
const port = Number(arg("--port") ?? 4810);
mkdirSync(dataDir, { recursive: true });

const runs = sqliteTable("runs", { id: integer("id").primaryKey({ autoIncrement: true }), kind: text("kind").notNull(), at: text("at").notNull(), ok: integer("ok").notNull(), detail: text("detail") });
const sqlite = new Database(join(dataDir, "PROTOTYPE-wipe-me.sqlite"));
sqlite.run("CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, at TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT)");
const db = drizzle(sqlite);
const log = (kind: string, ok: boolean, detail: unknown) => db.insert(runs).values({ kind, at: new Date().toISOString(), ok: ok ? 1 : 0, detail: JSON.stringify(detail) }).run();

async function imapCheck() {
  if (!imapFile) throw new Error("--imap <fichier.json> manquant");
  const cfg = JSON.parse(readFileSync(imapFile, "utf8"));
  const steps: Record<string, unknown> = {};
  const t0 = performance.now();
  const client = new ImapFlow({ host: cfg.host, port: cfg.port, secure: cfg.secure, auth: { user: cfg.user, pass: cfg.password }, tls: { rejectUnauthorized: !cfg.acceptSelfSigned }, logger: false });
  await client.connect();
  steps.connectMs = Math.round(performance.now() - t0);
  steps.capabilities = [...client.capabilities.keys()].filter(c => /MOVE|UIDPLUS|IDLE|CONDSTORE|SPECIAL-USE|UTF8|ENABLE/.test(c));
  const folders = await client.list();
  steps.folderCount = folders.length;
  const target = "PROTOTYPE-mail-sorter/Été à trier";
  try { await client.mailboxCreate(target); steps.createFolder = "créé"; } catch (e: any) { steps.createFolder = e?.responseText ?? e?.message; }
  const msgId = `<proto-${Date.now()}@mail-sorter.invalid>`;
  const raw = `From: PROTOTYPE <proto@mail-sorter.invalid>\r\nTo: ${cfg.user}\r\nSubject: [PROTOTYPE mail-sorter] message de test (déplacé automatiquement)\r\nMessage-ID: ${msgId}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMessage de test déposé par le prototype mail-sorter. Peut être supprimé.\r\n`;
  const appended = await client.append("INBOX", raw, []);
  steps.append = { uid: appended?.uid ?? null };
  const lock = await client.getMailboxLock("INBOX");
  try {
    steps.permanentFlags = [...(client.mailbox && (client.mailbox as any).permanentFlags || [])];
    steps.searchByHeader = await client.search({ header: { "message-id": msgId } }, { uid: true });
    // Repli sans index serveur : on lit les enveloppes des derniers messages et on garde nos emails de test.
    const uids: number[] = [];
    const from = Math.max(1, (client.mailbox as any).uidNext - 200);
    for await (const m of client.fetch(`${from}:*`, { uid: true, envelope: true }, { uid: true })) {
      if (m.envelope?.subject?.startsWith("[PROTOTYPE mail-sorter]")) uids.push(m.uid);
    }
    steps.foundUids = uids;
    if (uids && uids.length) {
      const res = await client.messageMove(uids, target, { uid: true });
      steps.move = res ? { destination: (res as any).destination, uidMap: (res as any).uidMap ? Object.fromEntries((res as any).uidMap) : null } : res;
    }
  } finally { lock.release(); }
  const check = await client.getMailboxLock(target);
  try {
    const inTarget: string[] = [];
    for await (const m of client.fetch("1:*", { uid: true, envelope: true }, { uid: true })) inTarget.push(`${m.uid}: ${m.envelope?.subject}`);
    steps.foundInTarget = inTarget;
  } finally { check.release(); }
  const inbox = await client.getMailboxLock("INBOX");
  try {
    let left = 0;
    const from = Math.max(1, (client.mailbox as any).uidNext - 200);
    for await (const m of client.fetch(`${from}:*`, { envelope: true, uid: true }, { uid: true })) if (m.envelope?.subject?.startsWith("[PROTOTYPE mail-sorter]")) left++;
    steps.testMailsLeftInInbox = left;
  } finally { inbox.release(); }
  await client.logout();
  steps.totalMs = Math.round(performance.now() - t0);
  return steps;
}

const app = new Hono();
app.post("/api/imap-check", async c => { try { const s = await imapCheck(); log("imap", true, s); return c.json({ ok: true, ...s }); } catch (e: any) { log("imap", false, e?.message); return c.json({ ok: false, error: e?.message, code: e?.code, response: e?.responseText }, 500); } });
app.post("/api/db-check", c => { log("db", true, { runtime: `bun ${Bun.version}` }); return c.json({ ok: true, runs: db.select().from(runs).all().slice(-5), file: join(dataDir, "PROTOTYPE-wipe-me.sqlite") }); });
app.get("/api/health", c => c.json({ ok: true, bun: Bun.version, platform: process.platform, arch: process.arch, dataDir }));

const server = Bun.serve({ port, hostname: process.env.PROTO_HOST ?? "127.0.0.1", routes: { "/": index }, fetch: app.fetch });
console.log(`PROTOTYPE prêt sur http://${server.hostname}:${server.port} (données : ${dataDir})`);
const stop = (sig: string) => { console.log(`${sig} reçu : arrêt propre`); server.stop(); sqlite.close(); process.exit(0); };
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));
