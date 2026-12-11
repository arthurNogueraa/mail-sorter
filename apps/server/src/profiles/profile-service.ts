import type { Database } from "bun:sqlite";
import { type ProfileContent, parseProfileContent } from "@mail-sorter/core";
import type { ProviderService } from "../providers/provider-service";

export type ProfileVersion = { number: number; content: ProfileContent; createdAt: string };
export type ProfileView = { id: number; name: string; version: ProfileVersion };
export type SaveResult =
  | { ok: true; profile: ProfileView }
  | { ok: false; status: 400; errors: string[] }
  | { ok: false; status: 422; error: string }
  | { ok: false; status: 404; error: string };

type VersionRow = { number: number; content: string; created_at: string };

export class ProfileService {
  constructor(
    private readonly db: Database,
    private readonly providers: ProviderService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Contrôle complet d'un contenu : forme, règles, modèles choisissables. */
  async check(
    raw: unknown,
  ): Promise<{ ok: true; content: ProfileContent } | Exclude<SaveResult, { ok: true }>> {
    const parsed = parseProfileContent(raw);
    if (!parsed.ok) return { ok: false, status: 400, errors: parsed.errors };
    const content = parsed.content;
    for (const ref of [content, ...(content.fallback ? [content.fallback] : [])]) {
      const s = await this.providers.isSelectable(ref.providerId, ref.model);
      if (!s.ok) return { ok: false, status: 422, error: s.reason };
    }
    return { ok: true, content };
  }

  private latest(id: number): ProfileVersion | null {
    const row = this.db
      .query<VersionRow, [number]>(
        "SELECT number, content, created_at FROM profile_versions WHERE profile_id = ? ORDER BY number DESC LIMIT 1",
      )
      .get(id);
    return row ? { number: row.number, content: JSON.parse(row.content), createdAt: row.created_at } : null;
  }

  private addVersion(id: number, number: number, content: ProfileContent): void {
    this.db.run(
      "INSERT INTO profile_versions (profile_id, number, content, created_at) VALUES (?, ?, ?, ?)",
      [id, number, JSON.stringify(content), new Date(this.now()).toISOString()],
    );
  }

  get(id: number): ProfileView | null {
    const p = this.db
      .query<{ id: number; name: string }, [number]>("SELECT id, name FROM profiles WHERE id = ?")
      .get(id);
    const version = p ? this.latest(p.id) : null;
    return p && version ? { id: p.id, name: p.name, version } : null;
  }

  async create(name: string, raw: unknown): Promise<SaveResult> {
    const checked = await this.check(raw);
    if (!checked.ok) return checked;
    const { content } = checked;
    const id = this.db.transaction(() => {
      const row = this.db
        .query<{ id: number }, [string, string]>(
          "INSERT INTO profiles (name, created_at) VALUES (?, ?) RETURNING id",
        )
        .get(name, new Date(this.now()).toISOString());
      if (!row) throw new Error("création du Profil impossible");
      this.addVersion(row.id, 1, content);
      return row.id;
    })();
    return { ok: true, profile: this.get(id) as ProfileView };
  }

  list(): ProfileView[] {
    return this.db
      .query<{ id: number }, []>("SELECT id FROM profiles ORDER BY name")
      .all()
      .map((r) => this.get(r.id))
      .filter((p): p is ProfileView => p !== null);
  }

  versions(id: number): ProfileVersion[] {
    return this.db
      .query<VersionRow, [number]>(
        "SELECT number, content, created_at FROM profile_versions WHERE profile_id = ? ORDER BY number DESC",
      )
      .all(id)
      .map((r) => ({ number: r.number, content: JSON.parse(r.content), createdAt: r.created_at }));
  }

  /** Toute modification de contenu crée une nouvelle Version ; un contenu identique n'en crée pas. */
  async update(id: number, name: string, raw: unknown): Promise<SaveResult> {
    const current = this.latest(id);
    if (!current) return { ok: false, status: 404, error: "Profil introuvable." };
    const checked = await this.check(raw);
    if (!checked.ok) return checked;
    this.db.transaction(() => {
      this.db.run("UPDATE profiles SET name = ? WHERE id = ?", [name, id]);
      if (JSON.stringify(checked.content) !== JSON.stringify(current.content)) {
        this.addVersion(id, current.number + 1, checked.content);
      }
    })();
    return { ok: true, profile: this.get(id) as ProfileView };
  }

  /** Revenir à une Version : crée une nouvelle Version avec son contenu (l'historique n'est jamais réécrit). */
  restore(id: number, number: number): SaveResult {
    const target = this.versions(id).find((v) => v.number === number);
    const current = this.latest(id);
    if (!target || !current) return { ok: false, status: 404, error: "Version introuvable." };
    this.addVersion(id, current.number + 1, target.content);
    return { ok: true, profile: this.get(id) as ProfileView };
  }

  exists(id: number): boolean {
    return this.db.query("SELECT 1 FROM profiles WHERE id = ?").get(id) !== null;
  }
}
