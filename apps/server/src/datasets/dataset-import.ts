import type { Database } from "bun:sqlite";
import { emailKey } from "@mail-sorter/core";
import type { FetchMessageObject, ImapFlow } from "imapflow";
import { parseEml } from "../decision/parse-eml";
import type { PassageService } from "../passages/passage-service";
import { NO_CONTROL, type TaskControl } from "../tasks/task-service";
import type { DatasetService, NewEmail, Suggestion } from "./dataset-service";

export type ImportResult = { added: number; duplicates: number; missing: number };
type Fail = { ok: false; status: 400 | 404 | 409 | 502; error: string };
/** Passe un travail IMAP par la file de la Boîte (une seule connexion à la fois). */
type Queue = <T>(
  mailboxId: number,
  work: () => Promise<T>,
) => Promise<{ ok: true; value: T } | { ok: false; error: string }>;

const keyOf = (m: FetchMessageObject) =>
  emailKey({
    messageId: m.envelope?.messageId,
    from: m.envelope?.from?.[0]?.address,
    date: m.envelope?.date ? new Date(m.envelope.date).toISOString() : undefined,
    subject: m.envelope?.subject,
    size: m.size,
  });

/** Récupère les emails par lots : progression visible, arrêt possible entre deux lots, serveur disponible. */
async function fetchEmails(
  client: ImapFlow,
  uids: number[],
  source: NewEmail["source"],
  control: TaskControl,
): Promise<NewEmail[]> {
  if (uids.length === 0) return [];
  const out: NewEmail[] = [];
  control.progress(0, uids.length);
  for (let i = 0; i < uids.length; i += FETCH_BATCH) {
    if (control.signal.aborted) break;
    for await (const m of client.fetch(
      uids.slice(i, i + FETCH_BATCH).join(","),
      { uid: true, envelope: true, size: true, source: true },
      { uid: true },
    )) {
      if (m.source) out.push({ email: await parseEml(m.source), key: keyOf(m), source });
    }
    control.progress(Math.min(i + FETCH_BATCH, uids.length), uids.length);
    await control.breathe();
  }
  return out;
}

const FETCH_BATCH = 25;

/** Import d'emails dans un Jeu de données depuis une Boîte (dossier et période, recherche) ou depuis le journal. */
export class DatasetImporter {
  constructor(
    private readonly db: Database,
    private readonly datasets: DatasetService,
    private readonly passages: PassageService,
    private readonly viaQueue: Queue,
  ) {}

  private async withMailbox<T>(
    mailboxId: number,
    fn: (c: ImapFlow) => Promise<T>,
  ): Promise<{ ok: true; value: T } | Fail> {
    const q = await this.viaQueue(mailboxId, () => this.passages.withImap(mailboxId, fn));
    if (!q.ok) return { ok: false, status: 409, error: q.error };
    return q.value;
  }

  /** Dossier et période ; les plus récents d'abord, au plus `perSenderCap` emails par expéditeur et `limit` au total. */
  async fromMailbox(
    datasetId: number,
    o: {
      mailboxId: number;
      folder: string;
      since?: string;
      before?: string;
      perSenderCap?: number;
      limit: number;
    },
    control: TaskControl = NO_CONTROL,
  ): Promise<{ ok: true; result: ImportResult } | Fail> {
    const r = await this.withMailbox(o.mailboxId, async (client) => {
      const lock = await client.getMailboxLock(o.folder);
      try {
        const criteria = {
          ...(o.since ? { since: new Date(`${o.since}T00:00:00Z`) } : {}),
          ...(o.before ? { before: new Date(`${o.before}T00:00:00Z`) } : {}),
        };
        const uids =
          (await client.search(Object.keys(criteria).length ? criteria : { all: true }, { uid: true })) || [];
        if (uids.length === 0) return [];
        const envelopes: { uid: number; from: string; date: number }[] = [];
        for await (const m of client.fetch(
          uids.join(","),
          { uid: true, envelope: true, internalDate: true },
          { uid: true },
        )) {
          const date = m.internalDate ? new Date(m.internalDate).getTime() : 0;
          envelopes.push({ uid: m.uid, from: (m.envelope?.from?.[0]?.address ?? "").toLowerCase(), date });
        }
        envelopes.sort((a, b) => b.date - a.date || b.uid - a.uid);
        const perSender = new Map<string, number>();
        const picked: number[] = [];
        for (const e of envelopes) {
          if (picked.length >= o.limit) break;
          const n = perSender.get(e.from) ?? 0;
          if (o.perSenderCap && n >= o.perSenderCap) continue;
          perSender.set(e.from, n + 1);
          picked.push(e.uid);
        }
        return fetchEmails(client, picked, "mailbox", control);
      } finally {
        lock.release();
      }
    });
    if (!r.ok) return r;
    return { ok: true, result: { ...this.datasets.add(datasetId, r.value), missing: 0 } };
  }

  /** Recherche IMAP standard sur le sujet ou l'expéditeur (pas SEARCH HEADER, peu fiable). */
  async fromSearch(
    datasetId: number,
    o: { mailboxId: number; folder: string; query: string; limit: number },
    control: TaskControl = NO_CONTROL,
  ): Promise<{ ok: true; result: ImportResult } | Fail> {
    const r = await this.withMailbox(o.mailboxId, async (client) => {
      const lock = await client.getMailboxLock(o.folder);
      try {
        const uids =
          (await client.search({ or: [{ subject: o.query }, { from: o.query }] }, { uid: true })) || [];
        return fetchEmails(client, uids.sort((a, b) => b - a).slice(0, o.limit), "search", control);
      } finally {
        lock.release();
      }
    });
    if (!r.ok) return r;
    return { ok: true, result: { ...this.datasets.add(datasetId, r.value), missing: 0 } };
  }

  /**
   * Depuis le journal : l'email est relu là où il se trouve (dossier d'origine, destination, ou retour
   * après Annulation) et vérifié par sa clé. Des étiquettes peuvent être données (correction après une
   * Annulation) ; sinon la décision du modèle devient une suggestion, si le Profil est celui du Jeu.
   */
  async fromDecisions(
    datasetId: number,
    items: { decisionId: number; labels?: string[] }[],
  ): Promise<{ ok: true; result: ImportResult } | Fail> {
    type D = {
      id: number;
      mailbox_id: number;
      folder: string;
      uid: number;
      status: string;
      destination: string | null;
      destination_uid: number | null;
      undo_uid: number | null;
      email_key: string;
      retained: string;
      profile_id: number;
      profile_version: number;
    };
    const ref = this.datasets.get(datasetId)?.profile?.id ?? null;
    const rows = items
      .map((i) => ({
        item: i,
        d: this.db.query<D, [number]>("SELECT * FROM decisions WHERE id = ?").get(i.decisionId),
      }))
      .filter((x): x is { item: (typeof items)[number]; d: D } => x.d !== null);
    let missing = items.length - rows.length;
    let added = 0;
    let duplicates = 0;
    for (const mailboxId of [...new Set(rows.map((x) => x.d.mailbox_id))]) {
      const group = rows.filter((x) => x.d.mailbox_id === mailboxId);
      const r = await this.withMailbox(mailboxId, async (client) => {
        const found: { email: NewEmail; item: (typeof items)[number]; d: D }[] = [];
        for (const x of group) {
          const where =
            x.d.status === "undone" && x.d.undo_uid
              ? { folder: x.d.folder, uid: x.d.undo_uid }
              : x.d.status === "applied" && x.d.destination && x.d.destination_uid
                ? { folder: x.d.destination, uid: x.d.destination_uid }
                : { folder: x.d.folder, uid: x.d.uid };
          const lock = await client.getMailboxLock(where.folder).catch(() => null);
          if (!lock) continue;
          try {
            const [email] = await fetchEmails(client, [where.uid], "journal", NO_CONTROL);
            if (email && email.key === x.d.email_key) found.push({ email, item: x.item, d: x.d });
          } finally {
            lock.release();
          }
        }
        return found;
      });
      if (!r.ok) return r;
      missing += group.length - r.value.length;
      for (const f of r.value) {
        const suggestion: Suggestion | null =
          ref === f.d.profile_id
            ? {
                labels: (JSON.parse(f.d.retained) as { id: string }[]).map((c) => c.id),
                profileId: f.d.profile_id,
                version: f.d.profile_version,
              }
            : null;
        const res = this.datasets.add(datasetId, [{ ...f.email, suggestion }]);
        added += res.added;
        duplicates += res.duplicates;
        if (f.item.labels) {
          const id = this.db
            .query<{ id: number }, [number, string]>(
              "SELECT id FROM dataset_emails WHERE dataset_id = ? AND email_key = ?",
            )
            .get(datasetId, f.email.key)?.id;
          if (id) {
            const l = this.datasets.label(datasetId, id, f.item.labels);
            if (!l.ok) return { ok: false, status: 400, error: l.error };
          }
        }
      }
    }
    return { ok: true, result: { added, duplicates, missing } };
  }
}
