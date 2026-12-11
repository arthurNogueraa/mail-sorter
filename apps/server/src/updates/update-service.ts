import { isNewerVersion } from "@mail-sorter/core";
import type { Logger } from "../logger";
import type { Settings } from "../settings";

type Latest = { version: string; url: string; publishedAt: string | null };
export type UpdatesView = {
  current: string;
  enabled: boolean;
  /** Faux pour une version de développement (dépôt d'origine inconnu). */
  checkable: boolean;
  available: boolean;
  latest: Latest | null;
  checkedAt: string | null;
};
const EVERY_MS = 86_400_000;

/**
 * Vérification des nouvelles versions : au plus une fois par jour, auprès de l'API GitHub du dépôt d'origine,
 * sans aucune donnée envoyée (seul l'en-tête User-Agent, exigé par GitHub). Désactivable dans Réglages.
 */
export class UpdateService {
  constructor(
    private readonly d: {
      settings: Settings;
      version: string;
      repository: string | null;
      apiBase: string;
      now: () => number;
      logger: Logger;
    },
  ) {}

  enabled(): boolean {
    return this.d.settings.get("updates.enabled", true);
  }

  setEnabled(enabled: boolean): { enabled: boolean } {
    this.d.settings.set("updates.enabled", enabled);
    return { enabled };
  }

  view(): UpdatesView {
    const latest = this.d.settings.get<Latest | null>("updates.latest", null);
    const enabled = this.enabled();
    return {
      current: this.d.version,
      enabled,
      checkable: this.d.repository !== null,
      available: Boolean(enabled && latest && isNewerVersion(latest.version, this.d.version)),
      latest,
      checkedAt: this.d.settings.get<string | null>("updates.checkedAt", null),
    };
  }

  /** `force` : vérification demandée dans l'interface, sans attendre le délai d'un jour. */
  async check(force = false): Promise<UpdatesView> {
    if (!this.enabled() || !this.d.repository) return this.view();
    const last = this.d.settings.get<string | null>("updates.checkedAt", null);
    if (!force && last && this.d.now() - Date.parse(last) < EVERY_MS) return this.view();
    this.d.settings.set("updates.checkedAt", new Date(this.d.now()).toISOString());
    try {
      const res = await fetch(`${this.d.apiBase}/repos/${this.d.repository}/releases/latest`, {
        headers: { accept: "application/vnd.github+json", "user-agent": `mail-sorter/${this.d.version}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        this.d.logger.info("Vérification des mises à jour : aucune Release publiée", { status: res.status });
        return this.view();
      }
      const r = (await res.json()) as { tag_name?: string; html_url?: string; published_at?: string };
      if (r.tag_name && r.html_url?.startsWith("https://github.com/")) {
        this.d.settings.set("updates.latest", {
          version: r.tag_name.replace(/^v/, ""),
          url: r.html_url,
          publishedAt: r.published_at ?? null,
        });
      }
    } catch (e) {
      this.d.logger.info("Vérification des mises à jour impossible", { reason: (e as Error).name });
    }
    return this.view();
  }
}
