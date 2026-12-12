import type { Database } from "bun:sqlite";
import type { SecretDescription, SecretVault } from "../secrets/secret-vault";
import { type ImapSecurity, type ImapTestResult, testImapConnection } from "./imap-connection";

export type MailboxInput = {
  name: string;
  host: string;
  port: number;
  security: ImapSecurity;
  username: string;
  password: string;
  pinnedFingerprint?: string | null;
  watchedFolders?: string[];
  rootFolder?: string | null;
  profileId?: number | null;
  passageLimit?: number;
  /** Ancien réglage, accepté pour compatibilité : vrai = « simulation », faux = « auto ». */
  simulation?: boolean;
  mode?: SortMode;
  schedule?: string;
};
/** Mode de tri d'une Boîte (voir CONTEXT.md). */
export type SortMode = "simulation" | "review" | "auto";
export const SORT_MODES: readonly SortMode[] = ["simulation", "review", "auto"];
export type MailboxState = { status: "active" } | { status: "paused"; reason: string };
/** Vue publique d'une Boîte : jamais de mot de passe en clair. */
export type MailboxView = Omit<
  MailboxInput,
  | "password"
  | "watchedFolders"
  | "rootFolder"
  | "pinnedFingerprint"
  | "profileId"
  | "passageLimit"
  | "simulation"
  | "mode"
  | "schedule"
> & {
  id: number;
  schedule: string;
  /** Prochain créneau de Planification (ISO), ou null. */
  nextRunAt: string | null;
  /** Échecs passagers consécutifs et fin de l'attente en cours. */
  backoff: { failures: number; until: string | null };
  active: boolean;
  /** Vrai tant que rien n'est déplacé sans accord (modes « simulation » et « review »). */
  simulation: boolean;
  mode: SortMode;
  passageLimit: number;
  profile: { id: number; name: string } | null;
  pinnedFingerprint: string | null;
  watchedFolders: string[];
  rootFolder: string | null;
  password: SecretDescription;
  state: MailboxState;
};

type Row = {
  id: number;
  name: string;
  host: string;
  port: number;
  security: ImapSecurity;
  username: string;
  pinned_fingerprint: string | null;
  watched_folders: string;
  root_folder: string | null;
  profile_id: number | null;
  active: number;
  simulation: number;
  mode: SortMode;
  passage_limit: number;
  schedule: string;
  last_slot_at: string | null;
  paused_reason: string | null;
  transient_failures: number;
  backoff_until: string | null;
};
const COLUMNS =
  "id, name, host, port, security, username, pinned_fingerprint, watched_folders, root_folder, profile_id, active, simulation, mode, passage_limit, schedule, last_slot_at, paused_reason, transient_failures, backoff_until";
export const passwordRef = (id: number) => `mailbox:${id}:password`;

export class MailboxService {
  /** Calcul du prochain créneau, fourni par l'application (fuseau réglé). */
  nextRunFor: (schedule: string, lastSlotAt: string | null) => string | null = () => null;

  constructor(
    private readonly db: Database,
    private readonly vault: SecretVault,
  ) {}

  private row(id: number): Row | null {
    return this.db.query<Row, [number]>(`SELECT ${COLUMNS} FROM mailboxes WHERE id = ?`).get(id);
  }

  private view(r: Row): MailboxView {
    const password = this.vault.describe(passwordRef(r.id));
    const state: MailboxState =
      password.status !== "ok"
        ? { status: "paused", reason: "Identifiants à ressaisir." }
        : r.paused_reason
          ? { status: "paused", reason: r.paused_reason }
          : { status: "active" };
    return {
      id: r.id,
      name: r.name,
      host: r.host,
      port: r.port,
      security: r.security,
      username: r.username,
      pinnedFingerprint: r.pinned_fingerprint,
      watchedFolders: JSON.parse(r.watched_folders) as string[],
      rootFolder: r.root_folder,
      active: Boolean(r.active),
      simulation: r.mode !== "auto",
      mode: r.mode,
      passageLimit: r.passage_limit,
      schedule: r.schedule,
      backoff: { failures: r.transient_failures, until: r.backoff_until },
      nextRunAt: this.nextRunFor(r.schedule, r.last_slot_at),
      profile: r.profile_id
        ? this.db
            .query<{ id: number; name: string }, [number]>("SELECT id, name FROM profiles WHERE id = ?")
            .get(r.profile_id)
        : null,
      password,
      state,
    };
  }

  create(input: MailboxInput): MailboxView {
    return this.db.transaction(() => {
      const r = this.db
        .query<Row, (string | number | null)[]>(
          `INSERT INTO mailboxes (name, host, port, security, username, pinned_fingerprint, watched_folders, root_folder, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING ${COLUMNS}`,
        )
        .get(
          input.name,
          input.host,
          input.port,
          input.security,
          input.username,
          input.pinnedFingerprint ?? null,
          JSON.stringify(input.watchedFolders?.length ? input.watchedFolders : ["INBOX"]),
          input.rootFolder ?? null,
          new Date().toISOString(),
        );
      if (!r) throw new Error("création de la Boîte impossible");
      this.vault.put(passwordRef(r.id), input.password, "password");
      return this.view(r);
    })();
  }

  list(): MailboxView[] {
    return this.db
      .query<Row, []>(`SELECT ${COLUMNS} FROM mailboxes ORDER BY name`)
      .all()
      .map((r) => this.view(r));
  }

  get(id: number): MailboxView | null {
    const r = this.row(id);
    return r ? this.view(r) : null;
  }

  update(id: number, patch: Partial<MailboxInput>): MailboxView | null {
    const r = this.row(id);
    if (!r) return null;
    const mode: SortMode =
      patch.mode ?? (patch.simulation === undefined ? r.mode : patch.simulation ? "simulation" : "auto");
    this.db.transaction(() => {
      this.db.run(
        `UPDATE mailboxes SET name = ?, host = ?, port = ?, security = ?, username = ?,
           pinned_fingerprint = ?, watched_folders = ?, root_folder = ?, profile_id = ?, passage_limit = ?,
           simulation = ?, mode = ?, schedule = ? WHERE id = ?`,
        [
          patch.name ?? r.name,
          patch.host ?? r.host,
          patch.port ?? r.port,
          patch.security ?? r.security,
          patch.username ?? r.username,
          patch.pinnedFingerprint === undefined ? r.pinned_fingerprint : patch.pinnedFingerprint,
          patch.watchedFolders ? JSON.stringify(patch.watchedFolders) : r.watched_folders,
          patch.rootFolder === undefined ? r.root_folder : patch.rootFolder,
          patch.profileId === undefined ? r.profile_id : patch.profileId,
          patch.passageLimit ?? r.passage_limit,
          mode === "auto" ? 0 : 1,
          mode,
          patch.schedule ?? r.schedule,
          id,
        ],
      );
      if (patch.password) this.vault.put(passwordRef(id), patch.password, "password");
      // Configuration de connexion corrigée : la pause automatique est levée, on réessaie au prochain Passage.
      const fixesConnection = ["password", "host", "port", "security", "username", "pinnedFingerprint"].some(
        (k) => patch[k as keyof MailboxInput] !== undefined,
      );
      if (fixesConnection) {
        this.db.run(
          "UPDATE mailboxes SET paused_reason = NULL, transient_failures = 0, backoff_until = NULL WHERE id = ?",
          [id],
        );
      }
    })();
    return this.get(id);
  }

  remove(id: number): boolean {
    return this.db.transaction(() => {
      const changes = this.db.run("DELETE FROM mailboxes WHERE id = ?", [id]).changes;
      this.vault.remove(passwordRef(id));
      return changes > 0;
    })();
  }

  /** Teste une Boîte enregistrée avec son mot de passe stocké (jamais renvoyé). */
  async test(id: number): Promise<ImapTestResult | null> {
    const r = this.row(id);
    if (!r) return null;
    return testImapConnection({
      host: r.host,
      port: r.port,
      security: r.security,
      user: r.username,
      password: this.vault.reveal(passwordRef(id)),
      pinnedFingerprint: r.pinned_fingerprint,
    });
  }
}
