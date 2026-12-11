import type { Database } from "bun:sqlite";

/** Réglages faits dans l'application (table `settings`, valeurs JSON). */
export class Settings {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  get<T>(key: string, fallback: T): T {
    const row = this.db
      .query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?")
      .get(key);
    return row ? (JSON.parse(row.value) as T) : fallback;
  }

  set(key: string, value: unknown): void {
    this.db.run("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)", [
      key,
      JSON.stringify(value),
      new Date(this.now()).toISOString(),
    ]);
  }
}
