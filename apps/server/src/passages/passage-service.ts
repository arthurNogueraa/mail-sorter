import type { Database } from "bun:sqlite";
import {
  backoffDelayMs,
  categoryPath,
  computeAction,
  emailKey,
  MAX_TRANSIENT_FAILURES,
} from "@mail-sorter/core";
import type { ImapFlow } from "imapflow";
import { decideEmail } from "../decision/decision-engine";
import { parseEml } from "../decision/parse-eml";
import { openImap } from "../mailboxes/imap-connection";
import { type MailboxService, passwordRef } from "../mailboxes/mailbox-service";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import type { SecretVault } from "../secrets/secret-vault";
import { NO_CONTROL, type TaskControl } from "../tasks/task-service";
import { applyInSelectedFolder, folderDelimiter } from "./action-executor";

export type PassageSummary = {
  examined: number;
  decided: number;
  skipped: number;
  failed: number;
  /** Emails abandonnés pendant ce Passage (4 essais sans décision valide). */
  abandoned: number;
  remaining: number;
  /** Passage interrompu par une erreur passagère : le reste sera repris après l'attente. */
  deferred: boolean;
  /** Passage arrêté à la demande de l'utilisateur : le reste sera examiné au prochain Passage. */
  cancelled?: boolean;
  /** Décisions proposées à la validation (mode Avec validation). */
  proposed?: number;
  uidValidityResets: string[];
};

/** Premier essai + 3 réessais. */
const MAX_ATTEMPTS = 4;

export type PassageContext = {
  client: import("imapflow").ImapFlow;
  mailboxId: number;
  content: NonNullable<ReturnType<ProfileService["get"]>>["version"]["content"];
  profile: NonNullable<ReturnType<ProfileService["get"]>>;
  rootFolder: string | null;
  /** null = Mode simulation (rien n'est appliqué). */
  delimiter: string | null;
  summary: PassageSummary;
  /** Progression et arrêt à la demande (Passage lancé depuis l'interface). */
  control: TaskControl;
  /** Statut d'une décision non appliquée : « simulated » (simulation) ou « proposed » (Avec validation). */
  unapplied: "simulated" | "proposed";
};
export type PassageResult =
  | { ok: true; summary: PassageSummary }
  | { ok: false; status: 404 | 409 | 502; error: string };

export type MailboxRow = {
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
  mode: "simulation" | "review" | "auto";
  paused_reason: string | null;
};
type Deps = {
  db: Database;
  vault: SecretVault;
  mailboxes: MailboxService;
  profiles: ProfileService;
  providers: ProviderService;
  now?: () => number;
  /** Raison de suspension si un Fournisseur du Profil a atteint son budget mensuel. */
  budgetBlock?: (providerIds: number[]) => string | null;
  /** Nouvelles Propositions à valider (mode Avec validation) après un Passage : notification. */
  onProposals?: (mailboxId: number, count: number) => void;
};

/** Fournisseurs utilisés par un Profil : modèle principal et modèle de repli. */
export function profileProviders(content: {
  providerId: number;
  fallback?: { providerId: number } | null;
}): number[] {
  return [content.providerId, ...(content.fallback ? [content.fallback.providerId] : [])];
}

export class PassageService {
  private readonly now: () => number;
  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
  }

  private row(id: number): MailboxRow | null {
    return this.deps.db
      .query<MailboxRow, [number]>(
        `SELECT id, host, port, security, username, pinned_fingerprint, watched_folders, root_folder, profile_id,
                active, passage_limit, simulation, mode, paused_reason FROM mailboxes WHERE id = ?`,
      )
      .get(id);
  }

  /**
   * Connexion IMAP à une Boîte, quel que soit son état (import dans un Jeu de données) : la fonction
   * reçoit le client et la déconnexion est garantie.
   */
  async withImap<T>(
    id: number,
    fn: (client: ImapFlow) => Promise<T>,
  ): Promise<{ ok: true; value: T } | { ok: false; status: 404 | 502; error: string }> {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const opened = await this.open(m);
    if (!opened.ok) return { ok: false, status: 502, error: opened.error };
    try {
      return { ok: true, value: await fn(opened.client) };
    } finally {
      await opened.client.logout().catch(() => opened.client.close());
    }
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
  ): Promise<
    | { ok: true; simulation: boolean; mode: MailboxRow["mode"] }
    | { ok: false; status: 404 | 502; error: string }
  > {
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
    const mode = this.row(id)?.mode ?? "simulation";
    return { ok: true, simulation: mode !== "auto", mode };
  }

  /** Échec passager (surcharge, réseau) : attente croissante, puis pause après 5 échecs consécutifs. */
  private recordTransient(id: number, error: string, retryAfterMs?: number): void {
    const row = this.deps.db
      .query<{ n: number }, [number]>("SELECT transient_failures AS n FROM mailboxes WHERE id = ?")
      .get(id);
    const n = (row?.n ?? 0) + 1;
    if (n >= MAX_TRANSIENT_FAILURES) {
      this.deps.db.run(
        "UPDATE mailboxes SET transient_failures = ?, backoff_until = NULL, paused_reason = ? WHERE id = ?",
        [n, `Surcharge ou indisponibilité répétée (${n} échecs) : ${error}`, id],
      );
      return;
    }
    const until = new Date(this.now() + backoffDelayMs(n, retryAfterMs)).toISOString();
    this.deps.db.run("UPDATE mailboxes SET transient_failures = ?, backoff_until = ? WHERE id = ?", [
      n,
      until,
      id,
    ]);
  }

  private clearTransient(id: number): void {
    this.deps.db.run("UPDATE mailboxes SET transient_failures = 0, backoff_until = NULL WHERE id = ?", [id]);
  }

  private pause(id: number, reason: string): void {
    this.deps.db.run("UPDATE mailboxes SET paused_reason = ? WHERE id = ?", [reason, id]);
  }

  /**
   * Un Passage : réessaie d'abord les emails en échec (erreur définitive, moins de 4 essais), puis examine
   * les nouveaux emails des Dossiers surveillés, dans la limite du plafond. Une erreur passagère arrête le
   * Passage sans consommer l'email : il sera repris après l'attente.
   */
  async run(id: number, control: TaskControl = NO_CONTROL): Promise<PassageResult> {
    const r = await this.withSession(id, control, async (ctx, m) => {
      await this.retryFailed(ctx);
      if (!ctx.summary.deferred)
        await this.examineNew(ctx, JSON.parse(m.watched_folders) as string[], m.passage_limit);
    });
    if (r.ok && r.summary.proposed) this.deps.onProposals?.(id, r.summary.proposed);
    return r;
  }

  /**
   * Ouvre une session IMAP sur une Boîte prête (active, non en pause, avec un Profil) et y exécute `work`.
   * Gère les erreurs de connexion (pause ou attente) et la remise à zéro des échecs passagers.
   */
  async withSession(
    id: number,
    control: TaskControl,
    work: (ctx: PassageContext, m: MailboxRow) => Promise<void>,
  ): Promise<PassageResult> {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    if (m.paused_reason) return { ok: false, status: 409, error: `Boîte en pause : ${m.paused_reason}` };
    if (!m.active) return { ok: false, status: 409, error: "La Boîte n'est pas activée." };
    const profile = m.profile_id ? this.deps.profiles.get(m.profile_id) : null;
    if (!profile) return { ok: false, status: 409, error: "Aucun Profil actif pour cette Boîte." };
    const blocked = this.deps.budgetBlock?.(profileProviders(profile.version.content));
    if (blocked) return { ok: false, status: 409, error: blocked };

    const opened = await this.open(m);
    if (!opened.ok) {
      if (opened.kind === "unreachable") this.recordTransient(id, opened.error);
      // Identifiants refusés, certificat changé, TLS absent : pas de réessai aveugle, la Boîte se met en pause.
      else this.pause(id, opened.error);
      return { ok: false, status: 502, error: opened.error };
    }
    const { client } = opened;
    const ctx: PassageContext = {
      client,
      mailboxId: id,
      content: profile.version.content,
      profile,
      rootFolder: m.root_folder,
      delimiter: null,
      unapplied: "simulated",
      control,
      summary: {
        examined: 0,
        decided: 0,
        skipped: 0,
        failed: 0,
        abandoned: 0,
        remaining: 0,
        deferred: false,
        uidValidityResets: [],
      },
    };
    try {
      // Mode automatique, rien n'est appliqué (simulation, ou proposition à valider).
      ctx.delimiter = m.mode === "auto" ? await folderDelimiter(client) : null;
      ctx.unapplied = m.mode === "review" ? "proposed" : "simulated";
      await work(ctx, m);
    } catch (e) {
      // Coupure IMAP en cours de session : erreur passagère.
      this.recordTransient(id, `Connexion IMAP interrompue : ${(e as Error).message}`);
      ctx.summary.deferred = true;
    } finally {
      await client.logout().catch(() => client.close());
    }
    if (!ctx.summary.deferred) this.clearTransient(id);
    return { ok: true, summary: ctx.summary };
  }

  /** Classe un email d'un dossier déjà verrouillé (Rattrapage) ; ignoré s'il est déjà dans le registre. */
  async classify(ctx: PassageContext, folder: string, uid: number, uidValidity: string): Promise<void> {
    ctx.summary.examined++;
    await this.handle(ctx, folder, uid, uidValidity, null);
  }

  /** Simulation active pour la Boîte ? */
  isSimulation(id: number): boolean {
    return this.row(id)?.mode !== "auto";
  }

  /** Réessai des emails en échec définitif (au plus 3 réessais, puis abandon). */
  private async retryFailed(ctx: PassageContext): Promise<void> {
    const rows = this.deps.db
      .query<
        { email_key: string; folder: string; uid: number; uid_validity: string; attempts: number },
        [number]
      >(
        `SELECT email_key, folder, uid, uid_validity, attempts FROM processed_emails
         WHERE mailbox_id = ? AND status = 'failed' ORDER BY created_at`,
      )
      .all(ctx.mailboxId);
    for (const folder of [...new Set(rows.map((r) => r.folder))]) {
      const lock = await ctx.client.getMailboxLock(folder).catch(() => null);
      try {
        for (const r of rows.filter((x) => x.folder === folder)) {
          if (ctx.summary.deferred) return;
          if (ctx.control.signal.aborted) {
            ctx.summary.cancelled = true;
            return;
          }
          const sameFolder =
            lock && ctx.client.mailbox && String(ctx.client.mailbox.uidValidity) === r.uid_validity;
          if (!sameFolder) {
            this.deps.db.run(
              "UPDATE processed_emails SET status = 'abandoned', last_error = ? WHERE mailbox_id = ? AND email_key = ?",
              ["Email introuvable : le dossier a changé.", ctx.mailboxId, r.email_key],
            );
            ctx.summary.abandoned++;
            continue;
          }
          await this.handle(ctx, folder, r.uid, r.uid_validity, r);
        }
      } finally {
        lock?.release();
      }
    }
  }

  private async examineNew(ctx: PassageContext, folders: string[], limit: number): Promise<void> {
    const { db } = this.deps;
    const id = ctx.mailboxId;
    let budget = limit;
    let total = 0;
    for (const folder of folders) {
      if (ctx.summary.deferred) return;
      const lock = await ctx.client.getMailboxLock(folder);
      try {
        const box = ctx.client.mailbox;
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
            ctx.summary.uidValidityResets.push(folder);
            db.run("INSERT INTO mailbox_events (mailbox_id, kind, detail, created_at) VALUES (?, ?, ?, ?)", [
              id,
              "uidvalidity-reset",
              JSON.stringify({ folder, from: cursor.uid_validity, to: uidValidity }),
              this.iso(),
            ]);
          }
          cursor = { uid_validity: uidValidity, next_uid: box.uidNext };
          db.run(
            "INSERT OR REPLACE INTO folder_cursors (mailbox_id, folder, uid_validity, next_uid) VALUES (?, ?, ?, ?)",
            [id, folder, uidValidity, box.uidNext],
          );
        }
        if (box.uidNext <= cursor.next_uid) continue;
        const from = cursor.next_uid;
        const uids = ((await ctx.client.search({ uid: `${from}:*` }, { uid: true })) || [])
          .filter((u) => u >= from)
          .sort((a, b) => a - b);
        const now = uids.slice(0, Math.max(0, budget));
        ctx.summary.remaining += uids.length - now.length;
        total += now.length;
        ctx.control.progress(ctx.summary.examined, total);
        for (const uid of now) {
          if (ctx.control.signal.aborted) {
            // Arrêt demandé : les emails restants seront examinés au prochain Passage.
            ctx.summary.cancelled = true;
            ctx.summary.remaining += now.length - now.indexOf(uid);
            return;
          }
          budget--;
          ctx.summary.examined++;
          await this.handle(ctx, folder, uid, uidValidity, null);
          if (ctx.summary.deferred) {
            // Email non consommé : il sera repris au prochain Passage, ainsi que les suivants.
            ctx.summary.remaining += now.length - now.indexOf(uid);
            return;
          }
          db.run("UPDATE folder_cursors SET next_uid = ? WHERE mailbox_id = ? AND folder = ?", [
            uid + 1,
            id,
            folder,
          ]);
          ctx.control.progress(ctx.summary.examined, total);
        }
      } finally {
        lock.release();
      }
    }
  }

  /**
   * Classe un email (et applique l'Action hors simulation). `retry` : ligne du registre d'un email en échec
   * qu'on réessaie ; sinon c'est un nouvel email.
   */
  private async handle(
    ctx: PassageContext,
    folder: string,
    uid: number,
    uidValidity: string,
    retry: { email_key: string; attempts: number } | null,
  ): Promise<void> {
    const { db } = this.deps;
    const { client, mailboxId, content, profile } = ctx;
    const msg = await client.fetchOne(
      String(uid),
      { uid: true, envelope: true, source: true, size: true },
      { uid: true },
    );
    // fetchOne renvoie `false` si l'email a disparu : la chaîne optionnelle ne couvre pas ce cas.
    // biome-ignore lint/complexity/useOptionalChain: `msg` peut valoir false, pas seulement undefined.
    if (!msg || !msg.source) {
      if (retry) {
        db.run(
          "UPDATE processed_emails SET status = 'abandoned', last_error = ? WHERE mailbox_id = ? AND email_key = ?",
          ["Email introuvable dans son dossier.", mailboxId, retry.email_key],
        );
        ctx.summary.abandoned++;
      }
      return;
    }
    const env = msg.envelope;
    const key = emailKey({
      messageId: env?.messageId,
      from: env?.from?.[0]?.address,
      date: env?.date ? new Date(env.date).toISOString() : undefined,
      subject: env?.subject,
      size: msg.size,
    });
    if (
      !retry &&
      db.query("SELECT 1 FROM processed_emails WHERE mailbox_id = ? AND email_key = ?").get(mailboxId, key)
    ) {
      ctx.summary.skipped++;
      return;
    }
    const email = await parseEml(msg.source);
    const started = performance.now();
    const r = await decideEmail({
      profile: content,
      email,
      clientFor: (pid) => this.deps.providers.clientFor(pid, { mailboxId, profileId: profile.id }),
    });
    if (!r.ok && r.transient) {
      ctx.summary.deferred = true;
      this.recordTransient(mailboxId, r.error, r.retryAfterMs);
      return;
    }
    const durationMs = Math.round(performance.now() - started);
    const fromText = email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address;
    const action = r.ok ? computeAction(content, r.retained, email, ctx.rootFolder) : null;
    const outcome =
      action && ctx.delimiter !== null
        ? await applyInSelectedFolder(client, { uid, emailKey: key, action, delimiter: ctx.delimiter })
        : null;
    // Avec validation, seul un déplacement attend l'accord : « rester en place » n'a rien à valider.
    const unapplied = ctx.unapplied === "proposed" && action?.kind !== "move" ? "kept" : ctx.unapplied;
    const status = !r.ok ? "failed" : (outcome?.status ?? unapplied);
    const attempts = (retry?.attempts ?? 0) + 1;
    const abandoned = !r.ok && attempts >= MAX_ATTEMPTS;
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
        if (outcome?.status === "failed") ctx.summary.failed++;
        else ctx.summary.decided++;
        if (!outcome && unapplied === "proposed") ctx.summary.proposed = (ctx.summary.proposed ?? 0) + 1;
      } else {
        db.run(
          `INSERT INTO decisions (mailbox_id, folder, uid, email_key, subject, from_text, received_at, profile_id, profile_version,
             status, error, duration_ms, created_at, prompt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?)`,
          [...base, r.error, durationMs, this.iso(), r.prompt],
        );
        ctx.summary.failed++;
        if (abandoned) ctx.summary.abandoned++;
      }
      db.run(
        `INSERT INTO processed_emails (mailbox_id, email_key, folder, uid, uid_validity, status, created_at, attempts, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (mailbox_id, email_key) DO UPDATE SET status = excluded.status, attempts = excluded.attempts,
           last_error = excluded.last_error`,
        [
          mailboxId,
          key,
          folder,
          uid,
          uidValidity,
          r.ok ? "decided" : abandoned ? "abandoned" : "failed",
          this.iso(),
          attempts,
          r.ok ? null : r.error,
        ],
      );
    })();
  }

  /** Emails en échec (en cours de réessai ou abandonnés), toutes Boîtes. */
  failedEmails(): {
    mailbox: { id: number; name: string };
    emailKey: string;
    subject: string;
    from: string;
    status: string;
    attempts: number;
    error: string | null;
  }[] {
    type R = {
      mailbox_id: number;
      mailbox_name: string;
      email_key: string;
      status: string;
      attempts: number;
      last_error: string | null;
      subject: string | null;
      from_text: string | null;
    };
    return this.deps.db
      .query<R, []>(
        `SELECT p.mailbox_id, m.name AS mailbox_name, p.email_key, p.status, p.attempts, p.last_error,
           (SELECT subject FROM decisions d WHERE d.mailbox_id = p.mailbox_id AND d.email_key = p.email_key ORDER BY id DESC LIMIT 1) AS subject,
           (SELECT from_text FROM decisions d WHERE d.mailbox_id = p.mailbox_id AND d.email_key = p.email_key ORDER BY id DESC LIMIT 1) AS from_text
         FROM processed_emails p JOIN mailboxes m ON m.id = p.mailbox_id
         WHERE p.status IN ('failed', 'abandoned') ORDER BY p.created_at DESC`,
      )
      .all()
      .map((r) => ({
        mailbox: { id: r.mailbox_id, name: r.mailbox_name },
        emailKey: r.email_key,
        subject: r.subject ?? "(sujet inconnu)",
        from: r.from_text ?? "",
        status: r.status,
        attempts: r.attempts,
        error: r.last_error,
      }));
  }

  /** Relance manuelle : l'email repart avec un compteur d'essais à zéro et sera réessayé au prochain Passage. */
  resetFailed(mailboxId: number, key: string): boolean {
    return (
      this.deps.db.run(
        `UPDATE processed_emails SET status = 'failed', attempts = 0 WHERE mailbox_id = ? AND email_key = ?
         AND status IN ('failed', 'abandoned')`,
        [mailboxId, key],
      ).changes > 0
    );
  }

  /** Reprise manuelle d'une Boîte en pause automatique. */
  resume(id: number): void {
    this.deps.db.run(
      "UPDATE mailboxes SET paused_reason = NULL, transient_failures = 0, backoff_until = NULL WHERE id = ?",
      [id],
    );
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

  private simulatedRows(id: number, ids?: number[], status: "simulated" | "proposed" = "simulated") {
    type Row = {
      id: number;
      folder: string;
      uid: number;
      email_key: string;
      subject: string;
      action: string;
    };
    const rows = this.deps.db
      .query<Row, [number, string]>(
        "SELECT id, folder, uid, email_key, subject, action FROM decisions WHERE mailbox_id = ? AND status = ? ORDER BY id",
      )
      .all(id, status);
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
    status: "simulated" | "proposed" = "simulated",
  ): Promise<
    | { ok: true; summary: { applied: number; kept: number; movedByUser: number; failed: number } }
    | { ok: false; status: 404 | 502; error: string }
  > {
    const m = this.row(id);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const rows = this.simulatedRows(id, ids, status);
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
    let undoUid: number | null = null;
    let undoUidValidity: string | null = null;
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
        // UID de l'email revenu à sa place (COPYUID) : permet de l'ajouter ensuite à un Jeu de données.
        undoUid = moved.uidMap?.get(d.destination_uid) ?? null;
        undoUidValidity = moved.uidValidity === undefined ? null : String(moved.uidValidity);
      } finally {
        lock.release();
      }
    } finally {
      await client.logout();
    }
    this.deps.db.run(
      "UPDATE decisions SET status = 'undone', undone_at = ?, undo_uid = ?, undo_uid_validity = ? WHERE id = ?",
      [this.iso(), undoUid, undoUidValidity, decisionId],
    );
    return { ok: true };
  }
}
