import type { Database } from "bun:sqlite";
import { categoryPath, computeAction, emailKey } from "@mail-sorter/core";
import { decideEmail } from "../decision/decision-engine";
import { parseEml } from "../decision/parse-eml";
import { openImap } from "../mailboxes/imap-connection";
import { type MailboxService, passwordRef } from "../mailboxes/mailbox-service";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import type { SecretVault } from "../secrets/secret-vault";
import { applyInSelectedFolder, folderDelimiter } from "./action-executor";

export type PassageSummary = {
  examined: number;
  decided: number;
  skipped: number;
  failed: number;
  remaining: number;
  uidValidityResets: string[];
};
export type PassageResult =
  | { ok: true; summary: PassageSummary }
  | { ok: false; status: 404 | 409 | 502; error: string };

type MailboxRow = {
  id: number;
  host: string;
  port: number;
  security: "tls" | "starttls";
  username: string;
  pinned_fingerprint: string | null;
  watched_folders: string;
  root_folder: string | null;
  profile_id: number | null;
  active: number;
  passage_limit: number;
  simulation: number;
};
type Deps = {
  db: Database;
  vault: SecretVault;
  mailboxes: MailboxService;
  profiles: ProfileService;
  providers: ProviderService;
  now?: () => number;
};

export class PassageService {
  private readonly now: () => number;
  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
  }

  private row(id: number): MailboxRow | null {
    return this.deps.db
      .query<MailboxRow, [number]>(
        `SELECT id, host, port, security, username, pinned_fingerprint, watched_folders, root_folder, profile_id,
                active, passage_limit, simulation FROM mailboxes WHERE id = ?`,
      )
      .get(id);
  }

  private async open(m: MailboxRow) {
    return openImap({
      host: m.host,
      port: m.port,
      security: m.security,
      user: m.username,
      password: this.deps.vault.reveal(passwordRef(m.id)),
      pinnedFingerprint: m.pinned_fingerprint,
    });
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  /** Fixe le point de départ : seuls les emails arrivés ensuite seront examinés. */
  async activate(
    id: number,
  ): Promise<{ ok: true; simulation: boolean } | { ok: false; status: 404 | 502; error: string }> {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    const { client } = opened;
    try {
      for (const folder of JSON.parse(m.watched_folders) as string[]) {
        const st = await client.status(folder, { uidNext: true, uidValidity: true });
        if (!st) throw new Error(`Dossier surveillé introuvable : ${folder}`);
        this.deps.db.run(
          "INSERT OR REPLACE INTO folder_cursors (mailbox_id, folder, uid_validity, next_uid) VALUES (?, ?, ?, ?)",
          [id, folder, String(st.uidValidity), st.uidNext ?? 1],
        );
      }
      this.deps.db.run("UPDATE mailboxes SET active = 1 WHERE id = ?", [id]);
    } finally {
      await client.logout();
    }
    const sim = this.deps.db
      .query<{ s: number }, [number]>("SELECT simulation AS s FROM mailboxes WHERE id = ?")
      .get(id);
    return { ok: true, simulation: Boolean(sim?.s) };
  }

  /** Un Passage : examine les nouveaux emails des Dossiers surveillés, dans la limite du plafond. */
  async run(id: number): Promise<PassageResult> {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    if (!m.active) return { ok: false, status: 409, error: "La Boîte n'est pas activée." };
    const profile = m.profile_id ? this.deps.profiles.get(m.profile_id) : null;
    if (!profile) return { ok: false, status: 409, error: "Aucun Profil actif pour cette Boîte." };
    const content = profile.version.content;

    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    const { client } = opened;
    const summary: PassageSummary = {
      examined: 0,
      decided: 0,
      skipped: 0,
      failed: 0,
      remaining: 0,
      uidValidityResets: [],
    };
    let budget = m.passage_limit;
    const { db } = this.deps;
    try {
      // Hors simulation, les Actions sont appliquées : il faut le séparateur de dossiers de la Boîte.
      const delimiter = m.simulation ? null : await folderDelimiter(client);
      for (const folder of JSON.parse(m.watched_folders) as string[]) {
        const lock = await client.getMailboxLock(folder);
        try {
          const box = client.mailbox;
          if (!box) continue;
          const uidValidity = String(box.uidValidity);
          let cursor = db
            .query<{ uid_validity: string; next_uid: number }, [number, string]>(
              "SELECT uid_validity, next_uid FROM folder_cursors WHERE mailbox_id = ? AND folder = ?",
            )
            .get(id, folder);
          if (!cursor || cursor.uid_validity !== uidValidity) {
            // Dossier ajouté après l'activation, ou renumérotation : nouveau point de départ.
            if (cursor) {
              summary.uidValidityResets.push(folder);
              db.run(
                "INSERT INTO mailbox_events (mailbox_id, kind, detail, created_at) VALUES (?, ?, ?, ?)",
                [
                  id,
                  "uidvalidity-reset",
                  JSON.stringify({ folder, from: cursor.uid_validity, to: uidValidity }),
                  this.iso(),
                ],
              );
            }
            cursor = { uid_validity: uidValidity, next_uid: box.uidNext };
            db.run(
              "INSERT OR REPLACE INTO folder_cursors (mailbox_id, folder, uid_validity, next_uid) VALUES (?, ?, ?, ?)",
              [id, folder, uidValidity, box.uidNext],
            );
          }
          if (box.uidNext <= cursor.next_uid) continue;
          const uids = ((await client.search({ uid: `${cursor.next_uid}:*` }, { uid: true })) || [])
            .filter((u) => u >= (cursor?.next_uid ?? 0))
            .sort((a, b) => a - b);
          const now = uids.slice(0, Math.max(0, budget));
          summary.remaining += uids.length - now.length;
          for (const uid of now) {
            budget--;
            summary.examined++;
            await this.handle(
              client,
              id,
              folder,
              uid,
              uidValidity,
              content,
              profile,
              m.root_folder,
              summary,
              delimiter,
            );
            db.run("UPDATE folder_cursors SET next_uid = ? WHERE mailbox_id = ? AND folder = ?", [
              uid + 1,
              id,
              folder,
            ]);
          }
        } finally {
          lock.release();
        }
      }
    } finally {
      await client.logout();
    }
    return { ok: true, summary };
  }

  private async handle(
    client: import("imapflow").ImapFlow,
    mailboxId: number,
    folder: string,
    uid: number,
    uidValidity: string,
    content: ReturnType<ProfileService["get"]> extends infer P
      ? P extends { version: { content: infer C } }
        ? C
        : never
      : never,
    profile: NonNullable<ReturnType<ProfileService["get"]>>,
    rootFolder: string | null,
    summary: PassageSummary,
    /** null = Mode simulation (rien n'est appliqué). */
    delimiter: string | null,
  ): Promise<void> {
    const { db } = this.deps;
    const msg = await client.fetchOne(
      String(uid),
      { uid: true, envelope: true, source: true, size: true },
      { uid: true },
    );
    if (!msg) return;
    if (!msg.source) return;
    const env = msg.envelope;
    const key = emailKey({
      messageId: env?.messageId,
      from: env?.from?.[0]?.address,
      date: env?.date ? new Date(env.date).toISOString() : undefined,
      subject: env?.subject,
      size: msg.size,
    });
    if (
      db.query("SELECT 1 FROM processed_emails WHERE mailbox_id = ? AND email_key = ?").get(mailboxId, key)
    ) {
      summary.skipped++;
      return;
    }
    const email = await parseEml(msg.source);
    const started = performance.now();
    const r = await decideEmail({
      profile: content,
      email,
      clientFor: (pid) => this.deps.providers.clientFor(pid),
    });
    const durationMs = Math.round(performance.now() - started);
    const fromText = email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address;
    const action = r.ok ? computeAction(content, r.retained, email, rootFolder) : null;
    const outcome =
      action && delimiter !== null
        ? await applyInSelectedFolder(client, { uid, emailKey: key, action, delimiter })
        : null;
    const status = !r.ok ? "failed" : (outcome?.status ?? "simulated");
    const base = [
      mailboxId,
      folder,
      uid,
      key,
      email.subject,
      fromText,
      email.date,
      profile.id,
      profile.version.number,
    ];
    db.transaction(() => {
      if (r.ok) {
        db.run(
          `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
             status, retained, scores, justification, action, model, duration_ms, created_at, destination, applied_at, error,
             prompt, destination_uid, destination_uid_validity)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ...base,
            status,
            JSON.stringify(
              r.retained.map((cid) => ({ id: cid, path: categoryPath(content.categories, cid) })),
            ),
            JSON.stringify(r.scores),
            r.justification,
            JSON.stringify(action),
            r.modelUsed,
            durationMs,
            this.iso(),
            outcome?.status === "applied" ? outcome.destination : null,
            outcome && outcome.status !== "failed" ? this.iso() : null,
            outcome?.status === "failed" ? outcome.error : null,
            r.prompt,
            outcome?.status === "applied" ? outcome.destinationUid : null,
            outcome?.status === "applied" ? outcome.destinationUidValidity : null,
          ],
        );
        if (outcome?.status === "failed") summary.failed++;
        else summary.decided++;
      } else {
        db.run(
          `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
             status, error, duration_ms, created_at, prompt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?)`,
          [...base, r.error, durationMs, this.iso(), r.prompt],
        );
        summary.failed++;
      }
      db.run(
        `INSERT INTO processed_emails (mailbox_id, email_key, folder, uid, uid_validity, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [mailboxId, key, folder, uid, uidValidity, r.ok ? "decided" : "failed", this.iso()],
      );
    })();
  }

  /** Journal d'une Boîte, du plus récent au plus ancien. */
  journal(id: number, limit = 100): unknown[] {
    type Row = {
      id: number;
      folder: string;
      uid: number;
      subject: string;
      from_text: string;
      received_at: string;
      profile_id: number;
      profile_version: number;
      status: string;
      retained: string;
      scores: string;
      justification: string;
      action: string | null;
      model: string | null;
      error: string | null;
      duration_ms: number;
      created_at: string;
      destination: string | null;
    };
    return this.deps.db
      .query<Row, [number, number]>("SELECT * FROM decisions WHERE mailbox_id = ? ORDER BY id DESC LIMIT ?")
      .all(id, limit)
      .map((r) => ({
        id: r.id,
        folder: r.folder,
        uid: r.uid,
        subject: r.subject,
        from: r.from_text,
        receivedAt: r.received_at,
        profileId: r.profile_id,
        profileVersion: r.profile_version,
        status: r.status,
        retained: JSON.parse(r.retained),
        scores: JSON.parse(r.scores),
        justification: r.justification,
        action: r.action ? JSON.parse(r.action) : null,
        model: r.model,
        error: r.error,
        durationMs: r.duration_ms,
        createdAt: r.created_at,
        destination: r.destination,
      }));
  }

  private simulatedRows(id: number, ids?: number[]) {
    type Row = {
      id: number;
      folder: string;
      uid: number;
      email_key: string;
      subject: string;
      action: string;
    };
    const rows = this.deps.db
      .query<Row, [number]>(
        "SELECT id, folder, uid, email_key, subject, action FROM decisions WHERE mailbox_id = ? AND status = 'simulated' ORDER BY id",
      )
      .all(id);
    return ids ? rows.filter((r) => ids.includes(r.id)) : rows;
  }

  /** Décisions simulées et, pour chacune, si l'email est encore dans son Dossier surveillé. */
  async simulated(id: number): Promise<
    | {
        ok: true;
        items: { id: number; subject: string; folder: string; action: unknown; stillValid: boolean }[];
      }
    | { ok: false; status: 404 | 502; error: string }
  > {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const rows = this.simulatedRows(id);
    if (rows.length === 0) return { ok: true, items: [] };
    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    const { client } = opened;
    const items: { id: number; subject: string; folder: string; action: unknown; stillValid: boolean }[] = [];
    try {
      for (const folder of [...new Set(rows.map((r) => r.folder))]) {
        const lock = await client.getMailboxLock(folder).catch(() => null);
        try {
          for (const r of rows.filter((x) => x.folder === folder)) {
            let stillValid = false;
            if (lock) {
              const msg = await client.fetchOne(
                String(r.uid),
                { uid: true, envelope: true, size: true },
                { uid: true },
              );
              stillValid =
                !!msg &&
                emailKey({
                  messageId: msg.envelope?.messageId,
                  from: msg.envelope?.from?.[0]?.address,
                  date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : undefined,
                  subject: msg.envelope?.subject,
                  size: msg.size,
                }) === r.email_key;
            }
            items.push({
              id: r.id,
              subject: r.subject,
              folder: r.folder,
              action: JSON.parse(r.action),
              stillValid,
            });
          }
        } finally {
          lock?.release();
        }
      }
    } finally {
      await client.logout();
    }
    return { ok: true, items: items.sort((a, b) => a.id - b.id) };
  }

  /**
   * Applique des décisions simulées (toutes, ou celles de `ids`) avec l'Action **enregistrée** au moment
   * de la décision : une nouvelle Version du Profil ne la change pas.
   */
  async applySimulated(
    id: number,
    ids?: number[],
  ): Promise<
    | { ok: true; summary: { applied: number; kept: number; movedByUser: number; failed: number } }
    | { ok: false; status: 404 | 502; error: string }
  > {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const rows = this.simulatedRows(id, ids);
    const summary = { applied: 0, kept: 0, movedByUser: 0, failed: 0 };
    if (rows.length === 0) return { ok: true, summary };
    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    const { client } = opened;
    try {
      const delimiter = await folderDelimiter(client);
      for (const folder of [...new Set(rows.map((r) => r.folder))]) {
        const lock = await client.getMailboxLock(folder);
        try {
          for (const r of rows.filter((x) => x.folder === folder)) {
            const outcome = await applyInSelectedFolder(client, {
              uid: r.uid,
              emailKey: r.email_key,
              action: JSON.parse(r.action),
              delimiter,
            });
            this.deps.db.run(
              `UPDATE decisions SET status = ?, destination = ?, applied_at = ?, error = ?,
                 destination_uid = ?, destination_uid_validity = ? WHERE id = ?`,
              [
                outcome.status,
                outcome.status === "applied" ? outcome.destination : null,
                this.iso(),
                outcome.status === "failed" ? outcome.error : null,
                outcome.status === "applied" ? outcome.destinationUid : null,
                outcome.status === "applied" ? outcome.destinationUidValidity : null,
                r.id,
              ],
            );
            if (outcome.status === "applied") summary.applied++;
            else if (outcome.status === "kept") summary.kept++;
            else if (outcome.status === "moved_by_user") summary.movedByUser++;
            else summary.failed++;
          }
        } finally {
          lock.release();
        }
      }
    } finally {
      await client.logout();
    }
    return { ok: true, summary };
  }

  /**
   * Annulation : remet l'email dans son dossier d'origine s'il est toujours à destination (UID de
   * destination + même clé). La décision passe « annulée » ; le registre garde l'email comme traité,
   * il ne sera donc jamais retraité.
   */
  async undo(
    decisionId: number,
  ): Promise<{ ok: true } | { ok: false; status: 404 | 409 | 502; error: string }> {
    type D = {
      mailbox_id: number;
      folder: string;
      email_key: string;
      status: string;
      destination: string | null;
      destination_uid: number | null;
      destination_uid_validity: string | null;
    };
    const d = this.deps.db
      .query<D, [number]>(
        `SELECT mailbox_id, folder, email_key, status, destination, destination_uid, destination_uid_validity
         FROM decisions WHERE id = ?`,
      )
      .get(decisionId);
    if (!d) return { ok: false, status: 404, error: "Décision introuvable." };
    if (d.status !== "applied" || !d.destination || !d.destination_uid) {
      return {
        ok: false,
        status: 409,
        error: "Seule une Action appliquée (email déplacé) peut être annulée.",
      };
    }
    const m = this.row(d.mailbox_id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    const { client } = opened;
    try {
      const lock = await client.getMailboxLock(d.destination).catch(() => null);
      if (!lock) return { ok: false, status: 409, error: `Le dossier « ${d.destination} » n'existe plus.` };
      try {
        const sameFolder =
          !d.destination_uid_validity ||
          String(client.mailbox ? client.mailbox.uidValidity : "") === d.destination_uid_validity;
        const msg = sameFolder
          ? await client.fetchOne(
              String(d.destination_uid),
              { uid: true, envelope: true, size: true },
              { uid: true },
            )
          : false;
        const key =
          msg &&
          emailKey({
            messageId: msg.envelope?.messageId,
            from: msg.envelope?.from?.[0]?.address,
            date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : undefined,
            subject: msg.envelope?.subject,
            size: msg.size,
          });
        if (!msg || key !== d.email_key) {
          return {
            ok: false,
            status: 409,
            error: `L'email n'est plus dans « ${d.destination} » : il a été déplacé entre-temps.`,
          };
        }
        const moved = await client.messageMove(String(d.destination_uid), d.folder, { uid: true });
        if (!moved) return { ok: false, status: 502, error: "Le serveur a refusé le déplacement retour." };
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }
    this.deps.db.run("UPDATE decisions SET status = 'undone', undone_at = ? WHERE id = ?", [
      this.iso(),
      decisionId,
    ]);
    return { ok: true };
  }
}
