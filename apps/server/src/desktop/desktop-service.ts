import type { Database } from "bun:sqlite";
import type { AlertService } from "../alerts/alert-service";
import type { Scheduler } from "../scheduling/scheduler";
import type { Settings } from "../settings";

export type DesktopNotification = { title: string; body: string };
type Autostart = { enabled: boolean; decided: boolean };

/** Temps écoulé, en français. */
function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.floor(h / 24)} j`;
}

/**
 * Ce dont la coquille de l'app installée a besoin pour vivre en arrière-plan : état du menu de l'icône,
 * notifications système à afficher, préférences (lancement à l'ouverture de session, message de la
 * première fermeture) et « Trier maintenant ». La coquille interroge ; la logique reste ici, testée.
 */
export class DesktopService {
  private readonly queue: DesktopNotification[] = [];

  constructor(
    private readonly d: {
      db: Database;
      settings: Settings;
      scheduler: Scheduler;
      alerts: () => AlertService;
      now: () => number;
      startOfToday: () => string;
      timezone: () => string;
    },
  ) {}

  /** File des notifications (bornée : on garde les 50 plus récentes si la coquille ne relève pas). */
  push(n: DesktopNotification): void {
    this.queue.push(n);
    if (this.queue.length > 50) this.queue.splice(0, this.queue.length - 50);
  }

  /** Notifications à afficher ; chacune n'est remise qu'une fois. */
  take(): DesktopNotification[] {
    return this.queue.splice(0);
  }

  private autostartPref(): Autostart {
    return this.d.settings.get<Autostart>("desktop.autostart", { enabled: false, decided: false });
  }

  /** Lancement à l'ouverture de session : proposé une seule fois, dès qu'une Boîte est activée. */
  autostart(): { enabled: boolean; suggest: boolean } {
    const pref = this.autostartPref();
    const anyActive = Boolean(this.d.db.query("SELECT 1 FROM mailboxes WHERE active = 1").get());
    return { enabled: pref.enabled, suggest: !pref.decided && anyActive };
  }

  setAutostart(enabled: boolean) {
    this.d.settings.set("desktop.autostart", { enabled, decided: true });
    return this.autostart();
  }

  markTrayHint(): void {
    this.d.settings.set("desktop.trayHintShown", true);
  }

  tray() {
    const now = this.d.now();
    const last = this.d.db
      .query<{ at: string | null }, []>("SELECT MAX(finished_at) AS at FROM jobs WHERE status = 'done'")
      .get()?.at;
    const sorted =
      this.d.db
        .query<{ n: number }, [string]>(
          "SELECT COUNT(*) AS n FROM decisions WHERE status = 'applied' AND created_at >= ?",
        )
        .get(this.d.startOfToday())?.n ?? 0;
    const summary = last
      ? `Dernier tri ${ago(now - Date.parse(last))} · ${sorted} email${sorted > 1 ? "s" : ""} rangé${sorted > 1 ? "s" : ""} aujourd'hui`
      : "Aucun tri pour l'instant";
    const alerts = this.d.alerts().current();
    const status = this.d.scheduler.status();
    return {
      summary,
      alert: alerts.length > 0,
      alerts: alerts.length,
      paused: status.paused,
      pausedUntil: status.pausedUntil,
      /** Libellé prêt à afficher dans le menu (la coquille ne formate pas les dates). */
      pausedLabel: status.paused
        ? status.pausedUntil
          ? `Pause globale jusqu'à ${new Date(status.pausedUntil).toLocaleString("fr-FR", {
              timeZone: this.d.timezone(),
              weekday: "long",
              hour: "2-digit",
              minute: "2-digit",
            })}`
          : "Pause globale (indéfinie)"
        : null,
      autostart: this.autostartPref().enabled,
      trayHintShown: this.d.settings.get("desktop.trayHintShown", false),
      /** La coquille ne cherche les mises à jour que si l'utilisateur ne l'a pas désactivé. */
      updatesEnabled: this.d.settings.get("updates.enabled", true),
    };
  }

  /** « Trier maintenant » : un Passage pour chaque Boîte prête (active, avec un Profil, pas en pause). */
  runAll(): { started: number } {
    const ids = this.d.db
      .query<{ id: number }, []>(
        "SELECT id FROM mailboxes WHERE active = 1 AND profile_id IS NOT NULL AND paused_reason IS NULL ORDER BY id",
      )
      .all();
    return { started: ids.filter((m) => this.d.scheduler.enqueue(m.id)).length };
  }
}
