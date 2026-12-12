import type { Database } from "bun:sqlite";
import {
  type Action,
  categoryPath,
  computeAction,
  type EmailMessage,
  emailBodyText,
  emailKey,
  type ProfileContent,
  splitMbox,
} from "@mail-sorter/core";
import { parseEml } from "../decision/parse-eml";
import type { ProfileService, SaveResult } from "../profiles/profile-service";
import { NO_CONTROL, type TaskControl } from "../tasks/task-service";

export type DatasetSource = "mailbox" | "search" | "journal" | "file";
export type Suggestion = { labels: string[]; profileId: number; version: number };
export type DatasetView = {
  id: number;
  name: string;
  profile: { id: number; name: string } | null;
  total: number;
  labeled: number;
  suggested: number;
  createdAt: string;
};
export type Column = { id: string; name: string; path: string; group: string; depth: number };
export type Row = {
  id: number;
  from: string;
  subject: string;
  date: string;
  source: DatasetSource;
  labels: string[] | null;
  suggestion: Suggestion | null;
  expectedAction: Action | null;
  /** Profils qui montrent cet email comme Exemple épinglé (Version courante). */
  pinnedIn: { id: number; name: string }[];
};
export type NewEmail = { email: EmailMessage; key: string; source: DatasetSource };
type EmailRow = {
  id: number;
  dataset_id: number;
  email_key: string;
  email: string;
  source: DatasetSource;
  labels: string | null;
  suggestion: string | null;
};

const MAX_HTML = 200_000;
const formatFrom = (e: EmailMessage) => (e.from.name ? `${e.from.name} <${e.from.address}>` : e.from.address);

/** Clé d'un email importé depuis un fichier : Message-ID, sinon empreinte (comme pour les Boîtes). */
export async function parseForDataset(
  source: string | Uint8Array,
): Promise<{ email: EmailMessage; key: string }> {
  const email = await parseEml(source);
  const messageId = /^message-id:\s*(.+)$/im
    .exec(typeof source === "string" ? source : new TextDecoder().decode(source.slice(0, 64_000)))?.[1]
    ?.trim();
  const key = emailKey({
    messageId,
    from: email.from.address,
    date: email.date || undefined,
    subject: email.subject,
    size: typeof source === "string" ? source.length : source.length,
  });
  return { email, key };
}

/** Profondeur et groupe (Catégorie de premier niveau) de chaque Catégorie, dans l'ordre de l'arbre (= priorité). */
export function columnsOf(content: ProfileContent): Column[] {
  const byId = new Map(content.categories.map((c) => [c.id, c]));
  const rootOf = (id: string) => {
    let c = byId.get(id);
    let depth = 0;
    while (c?.parentId && byId.get(c.parentId)) {
      c = byId.get(c.parentId);
      depth++;
    }
    return { root: c?.name ?? "", depth };
  };
  // Parcours en profondeur : un parent puis ses enfants, comme dans l'éditeur.
  const ordered: Column[] = [];
  const visit = (parentId: string | null) => {
    for (const c of content.categories.filter((x) => x.parentId === parentId)) {
      const { root, depth } = rootOf(c.id);
      ordered.push({
        id: c.id,
        name: c.name,
        path: categoryPath(content.categories, c.id),
        group: root,
        depth,
      });
      visit(c.id);
    }
  };
  visit(null);
  return ordered;
}

export class DatasetService {
  constructor(
    private readonly db: Database,
    private readonly profiles: ProfileService,
    private readonly now: () => number = Date.now,
  ) {}

  private iso() {
    return new Date(this.now()).toISOString();
  }

  private reference(datasetId: number): { id: number; name: string; content: ProfileContent } | null {
    const d = this.db
      .query<{ profile_id: number | null }, [number]>("SELECT profile_id FROM datasets WHERE id = ?")
      .get(datasetId);
    const p = d?.profile_id ? this.profiles.get(d.profile_id) : null;
    return p ? { id: p.id, name: p.name, content: p.version.content } : null;
  }

  list(): DatasetView[] {
    return this.db
      .query<{ id: number }, []>("SELECT id FROM datasets ORDER BY created_at DESC, id DESC")
      .all()
      .map((r) => this.get(r.id))
      .filter((d): d is DatasetView => d !== null);
  }

  get(id: number): DatasetView | null {
    const d = this.db
      .query<{ id: number; name: string; profile_id: number | null; created_at: string }, [number]>(
        "SELECT id, name, profile_id, created_at FROM datasets WHERE id = ?",
      )
      .get(id);
    if (!d) return null;
    const c = this.db
      .query<{ total: number; labeled: number | null; suggested: number | null }, [number]>(
        `SELECT COUNT(*) AS total, SUM(labels IS NOT NULL) AS labeled,
           SUM(labels IS NULL AND suggestion IS NOT NULL) AS suggested FROM dataset_emails WHERE dataset_id = ?`,
      )
      .get(id);
    const p = d.profile_id ? this.profiles.get(d.profile_id) : null;
    return {
      id: d.id,
      name: d.name,
      profile: p ? { id: p.id, name: p.name } : null,
      total: c?.total ?? 0,
      labeled: c?.labeled ?? 0,
      suggested: c?.suggested ?? 0,
      createdAt: d.created_at,
    };
  }

  create(name: string, profileId: number | null): DatasetView {
    const row = this.db
      .query<{ id: number }, [string, number | null, string]>(
        "INSERT INTO datasets (name, profile_id, created_at) VALUES (?, ?, ?) RETURNING id",
      )
      .get(name, profileId, this.iso());
    return this.get(row?.id ?? 0) as DatasetView;
  }

  update(id: number, patch: { name?: string; profileId?: number | null }): DatasetView | null {
    const d = this.get(id);
    if (!d) return null;
    this.db.run("UPDATE datasets SET name = ?, profile_id = ? WHERE id = ?", [
      patch.name ?? d.name,
      patch.profileId === undefined ? (d.profile?.id ?? null) : patch.profileId,
      id,
    ]);
    return this.get(id);
  }

  remove(id: number): boolean {
    return this.db.run("DELETE FROM datasets WHERE id = ?", [id]).changes > 0;
  }

  removeEmail(datasetId: number, emailId: number): boolean {
    return (
      this.db.run("DELETE FROM dataset_emails WHERE dataset_id = ? AND id = ?", [datasetId, emailId])
        .changes > 0
    );
  }

  /** Ajoute des emails ; un email déjà présent (même clé) est ignoré. */
  add(
    datasetId: number,
    emails: (NewEmail & { suggestion?: Suggestion | null })[],
  ): { added: number; duplicates: number } {
    let added = 0;
    const insert = this.db.query(
      `INSERT OR IGNORE INTO dataset_emails (dataset_id, email_key, email, source, suggestion, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    this.db.transaction(() => {
      for (const e of emails) {
        const stored = {
          ...e.email,
          html: e.email.html && e.email.html.length > MAX_HTML ? undefined : e.email.html,
        };
        added += insert.run(
          datasetId,
          e.key,
          JSON.stringify(stored),
          e.source,
          e.suggestion ? JSON.stringify(e.suggestion) : null,
          this.iso(),
        ).changes;
      }
    })();
    return { added, duplicates: emails.length - added };
  }

  /** Import de fichiers .eml (un email) et .mbox (plusieurs). */
  async importFiles(
    datasetId: number,
    files: { name: string; bytes: Uint8Array }[],
    control: TaskControl = NO_CONTROL,
  ) {
    const parsed: NewEmail[] = [];
    let failed = 0;
    const all = files.flatMap((f): (string | Uint8Array)[] =>
      /\.mbox$/i.test(f.name) ? splitMbox(new TextDecoder().decode(f.bytes)) : [f.bytes],
    );
    control.progress(0, all.length);
    for (const [i, src] of all.entries()) {
      if (control.signal.aborted) break;
      try {
        parsed.push({ ...(await parseForDataset(src)), source: "file" });
      } catch {
        failed++;
      }
      // Un gros .mbox ne doit pas accaparer le serveur : on rend la main régulièrement.
      if (i % 20 === 19) {
        control.progress(i + 1, all.length);
        await control.breathe();
      }
    }
    control.progress(all.length, all.length);
    return { ...this.add(datasetId, parsed), failed };
  }

  private toRow(
    r: EmailRow,
    ref: ReturnType<DatasetService["reference"]>,
    pins: Map<number, { id: number; name: string }[]>,
  ): Row {
    const email = JSON.parse(r.email) as EmailMessage;
    const labels = r.labels ? (JSON.parse(r.labels) as string[]) : null;
    return {
      id: r.id,
      from: formatFrom(email),
      subject: email.subject,
      date: email.date,
      source: r.source,
      labels,
      suggestion: r.suggestion ? (JSON.parse(r.suggestion) as Suggestion) : null,
      // Action que le Profil de référence devrait produire (Dossier racine non compris : propre à chaque Boîte).
      expectedAction: labels && ref ? computeAction(ref.content, labels, email, null) : null,
      pinnedIn: pins.get(r.id) ?? [],
    };
  }

  /** Emails épinglés dans la Version courante de chaque Profil. */
  private pins(): Map<number, { id: number; name: string }[]> {
    const map = new Map<number, { id: number; name: string }[]>();
    for (const p of this.profiles.list()) {
      for (const ex of p.version.content.pinnedExamples ?? []) {
        if (ex.sourceId == null) continue;
        map.set(ex.sourceId, [...(map.get(ex.sourceId) ?? []), { id: p.id, name: p.name }]);
      }
    }
    return map;
  }

  sheet(datasetId: number): { columns: Column[]; rows: Row[] } | null {
    if (!this.get(datasetId)) return null;
    const ref = this.reference(datasetId);
    const pins = this.pins();
    const rows = this.db
      .query<EmailRow, [number]>("SELECT * FROM dataset_emails WHERE dataset_id = ? ORDER BY id")
      .all(datasetId)
      .map((r) => this.toRow(r, ref, pins));
    return { columns: ref ? columnsOf(ref.content) : [], rows };
  }

  private emailRow(datasetId: number, emailId: number): EmailRow | null {
    return this.db
      .query<EmailRow, [number, number]>("SELECT * FROM dataset_emails WHERE dataset_id = ? AND id = ?")
      .get(datasetId, emailId);
  }

  /** Étiquettes validées ; null efface l'étiquetage, [] signifie « aucune Catégorie ne convient ». */
  label(
    datasetId: number,
    emailId: number,
    labels: string[] | null,
  ): { ok: true; row: Row } | { ok: false; status: 400 | 404; error: string } {
    if (!this.emailRow(datasetId, emailId))
      return { ok: false, status: 404, error: "Email introuvable dans ce Jeu de données." };
    const ref = this.reference(datasetId);
    if (labels && ref) {
      const ids = new Set(ref.content.categories.map((c) => c.id));
      const unknown = labels.filter((l) => !ids.has(l));
      if (unknown.length)
        return { ok: false, status: 400, error: `Catégorie inconnue : ${unknown.join(", ")}.` };
    }
    this.db.run("UPDATE dataset_emails SET labels = ?, labeled_at = ? WHERE id = ?", [
      labels ? JSON.stringify([...new Set(labels)]) : null,
      labels ? this.iso() : null,
      emailId,
    ]);
    return { ok: true, row: this.toRow(this.emailRow(datasetId, emailId) as EmailRow, ref, this.pins()) };
  }

  /** La suggestion du pré-étiquetage devient l'étiquette (elle ne compte qu'une fois validée). */
  acceptSuggestion(datasetId: number, emailId: number) {
    const r = this.emailRow(datasetId, emailId);
    if (!r?.suggestion)
      return { ok: false as const, status: 404 as const, error: "Aucune suggestion pour cet email." };
    return this.label(datasetId, emailId, (JSON.parse(r.suggestion) as Suggestion).labels);
  }

  setSuggestion(emailId: number, suggestion: Suggestion): void {
    this.db.run("UPDATE dataset_emails SET suggestion = ? WHERE id = ?", [
      JSON.stringify(suggestion),
      emailId,
    ]);
  }

  /** Emails d'un Jeu de données (pour le pré-étiquetage et les Comparaisons). */
  emails(
    datasetId: number,
  ): { id: number; email: EmailMessage; labels: string[] | null; suggestion: Suggestion | null }[] {
    return this.db
      .query<EmailRow, [number]>("SELECT * FROM dataset_emails WHERE dataset_id = ? ORDER BY id")
      .all(datasetId)
      .map((r) => ({
        id: r.id,
        email: JSON.parse(r.email) as EmailMessage,
        labels: r.labels ? (JSON.parse(r.labels) as string[]) : null,
        suggestion: r.suggestion ? (JSON.parse(r.suggestion) as Suggestion) : null,
      }));
  }

  /** Épingle un email étiqueté dans un Profil : nouvelle Version qui contient l'exemple. */
  async pin(
    profileId: number,
    datasetEmailId: number,
  ): Promise<SaveResult | { ok: false; status: 400; error: string }> {
    const r = this.db
      .query<EmailRow, [number]>("SELECT * FROM dataset_emails WHERE id = ?")
      .get(datasetEmailId);
    if (!r) return { ok: false, status: 404, error: "Email introuvable." };
    if (!r.labels) return { ok: false, status: 400, error: "Seul un email étiqueté peut être épinglé." };
    const profile = this.profiles.get(profileId);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const email = JSON.parse(r.email) as EmailMessage;
    const existing = (profile.version.content.pinnedExamples ?? []).filter(
      (e) => e.sourceId !== datasetEmailId,
    );
    const example = {
      sourceId: datasetEmailId,
      email: {
        from: formatFrom(email),
        subject: email.subject,
        date: email.date,
        text: emailBodyText(email).slice(0, 4000),
      },
      labels: JSON.parse(r.labels) as string[],
    };
    return this.profiles.update(profileId, profile.name, {
      ...profile.version.content,
      pinnedExamples: [...existing, example],
    });
  }

  async unpin(profileId: number, datasetEmailId: number): Promise<SaveResult> {
    const profile = this.profiles.get(profileId);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const kept = (profile.version.content.pinnedExamples ?? []).filter((e) => e.sourceId !== datasetEmailId);
    return this.profiles.update(profileId, profile.name, {
      ...profile.version.content,
      pinnedExamples: kept,
    });
  }
}
