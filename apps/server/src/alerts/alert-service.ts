import type { Database } from "bun:sqlite";
import { count } from "@mail-sorter/core";
import type { Logger } from "../logger";
import type { MailboxService } from "../mailboxes/mailbox-service";
import type { ProviderService } from "../providers/provider-service";
import type { SecretVault } from "../secrets/secret-vault";
import type { Settings } from "../settings";

export type AlertKind =
  | "mailbox-paused"
  | "backoff"
  | "abandoned"
  | "budget-warning"
  | "budget-exceeded"
  | "provider-key";
export type Alert = {
  /** Identifiant stable du problème : sert au regroupement des envois. */
  key: string;
  kind: AlertKind;
  severity: "warning" | "error";
  message: string;
  mailbox?: { id: number; name: string };
  provider?: { id: number; name: string };
};
export type SummarySettings = { enabled: boolean; hour: number };
export type AlertSettingsView = {
  webhook: { configured: boolean; masked: string };
  summary: SummarySettings;
};

const WEBHOOK_REF = "alerts:webhook-url";
const RESEND_MS = 60 * 60_000;
const DEFAULT_SUMMARY: SummarySettings = { enabled: true, hour: 18 };

type Deps = {
  db: Database;
  vault: SecretVault;
  settings: Settings;
  mailboxes: MailboxService;
  providers: ProviderService;
  logger: Logger;
  version: string;
  now: () => number;
  timezone: () => string;
  /** Début de la journée en cours (ISO), dans le fuseau réglé. */
  startOfToday: () => string;
  /** App installée : file des notifications système, relevée par la coquille. */
  desktopNotifications?: { push(n: { title: string; body: string }): void };
};

/** Date (AAAA-MM-JJ) et heure locales dans un fuseau. */
function localClock(at: number, timezone: string): { date: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/**
 * Alertes : problèmes en cours (bandeau de l'UI), envoi par webhook regroupé (au plus une fois par heure
 * et par problème) et résumé quotidien. Pas de SMTP : le webhook JSON générique se branche sur n'importe quel outil.
 */
export class AlertService {
  constructor(private readonly d: Deps) {}

  current(): Alert[] {
    const alerts: Alert[] = [];
    const abandoned = new Map(
      this.d.db
        .query<{ mailbox_id: number; n: number }, []>(
          "SELECT mailbox_id, COUNT(*) AS n FROM processed_emails WHERE status = 'abandoned' GROUP BY mailbox_id",
        )
        .all()
        .map((r) => [r.mailbox_id, r.n]),
    );
    for (const m of this.d.mailboxes.list()) {
      const mailbox = { id: m.id, name: m.name };
      if (m.state.status === "paused") {
        alerts.push({
          key: `mailbox-paused:${m.id}`,
          kind: "mailbox-paused",
          severity: "error",
          message: `Boîte « ${m.name} » en pause : ${m.state.reason}`,
          mailbox,
        });
      } else if (m.backoff.failures > 0) {
        alerts.push({
          key: `backoff:${m.id}`,
          kind: "backoff",
          severity: "warning",
          message: `Boîte « ${m.name} » : ${count(m.backoff.failures, "échec passager", "échecs passagers")} d'affilée (serveur IMAP ou Fournisseur surchargé ou injoignable).`,
          mailbox,
        });
      }
      const n = abandoned.get(m.id) ?? 0;
      if (n > 0) {
        alerts.push({
          key: `abandoned:${m.id}`,
          kind: "abandoned",
          severity: "warning",
          message: `Boîte « ${m.name} » : ${n} email${n > 1 ? "s" : ""} abandonné${n > 1 ? "s" : ""} après 4 essais.`,
          mailbox,
        });
      }
    }
    for (const p of this.d.providers.list()) {
      const provider = { id: p.id, name: p.name };
      if (p.apiKey.status === "needs-reentry") {
        alerts.push({
          key: `provider-key:${p.id}`,
          kind: "provider-key",
          severity: "error",
          message: `Fournisseur « ${p.name} » : clé d'API à ressaisir.`,
          provider,
        });
      }
      const { monthly, spent, state } = p.budget;
      if (state === "exceeded") {
        alerts.push({
          key: `budget-exceeded:${p.id}`,
          kind: "budget-exceeded",
          severity: "error",
          message: `Fournisseur « ${p.name} » : budget mensuel atteint (${spent.toFixed(2)} $ / ${monthly?.toFixed(2)} $), Passages suspendus.`,
          provider,
        });
      } else if (state === "warning" && monthly) {
        alerts.push({
          key: `budget-warning:${p.id}`,
          kind: "budget-warning",
          severity: "warning",
          message: `Fournisseur « ${p.name} » : ${Math.floor((spent / monthly) * 100)} % du budget mensuel consommé.`,
          provider,
        });
      }
    }
    return alerts;
  }

  settingsView(): AlertSettingsView {
    const w = this.d.vault.describe(WEBHOOK_REF);
    return {
      webhook: { configured: w.status === "ok", masked: w.masked },
      summary: this.d.settings.get("alerts.summary", DEFAULT_SUMMARY),
    };
  }

  /** `webhookUrl` : null supprime le webhook. Seules les URL http(s) sont acceptées. */
  update(input: {
    webhookUrl?: string | null;
    summary?: SummarySettings;
  }): { ok: true } | { ok: false; error: string } {
    if (input.webhookUrl !== undefined && input.webhookUrl !== null) {
      let url: URL;
      try {
        url = new URL(input.webhookUrl);
      } catch {
        return { ok: false, error: "Adresse de webhook invalide." };
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return { ok: false, error: "Le webhook doit être une adresse http ou https." };
      }
    }
    if (input.webhookUrl === null) this.d.vault.remove(WEBHOOK_REF);
    else if (input.webhookUrl !== undefined) this.d.vault.put(WEBHOOK_REF, input.webhookUrl, "webhook");
    if (input.summary) this.d.settings.set("alerts.summary", input.summary);
    return { ok: true };
  }

  private envelope(type: string, text: string, extra: Record<string, unknown>) {
    return {
      type,
      app: { name: "mail-sorter", version: this.d.version },
      sentAt: new Date(this.d.now()).toISOString(),
      ...extra,
      // Texte prêt à afficher, pour les outils qui l'attendent (messageries, automatisations).
      text,
    };
  }

  /** Envoi d'un JSON au webhook : délai de 10 s, pas de redirection suivie. */
  private async send(payload: unknown): Promise<{ ok: boolean; status?: number; error?: string }> {
    if (this.d.vault.describe(WEBHOOK_REF).status !== "ok")
      return { ok: false, error: "Aucun webhook configuré." };
    try {
      const res = await fetch(this.d.vault.reveal(WEBHOOK_REF), {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": `mail-sorter/${this.d.version}` },
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      await res.body?.cancel();
      if (!res.ok) this.d.logger.warn("Webhook : réponse en erreur", { status: res.status });
      return { ok: res.ok, status: res.status };
    } catch (e) {
      this.d.logger.warn("Webhook injoignable", { reason: (e as Error).name });
      return { ok: false, error: `Webhook injoignable : ${(e as Error).message}` };
    }
  }

  test() {
    return this.send(this.envelope("test", "mail-sorter : test du webhook d'alertes.", {}));
  }

  /** Envoie les alertes dues : au plus une fois par heure et par problème (même si l'envoi échoue). */
  private hasWebhook(): boolean {
    return this.d.vault.describe(WEBHOOK_REF).status === "ok";
  }

  /**
   * Envoie les alertes dues (webhook et, dans l'app installée, notifications système) : au plus une fois
   * par heure et par problème, même si l'envoi échoue.
   */
  async notify(): Promise<void> {
    if (!this.hasWebhook() && !this.d.desktopNotifications) return;
    const now = this.d.now();
    for (const alert of this.current()) {
      const last = this.d.db
        .query<{ at: string }, [string]>("SELECT last_sent_at AS at FROM alert_notifications WHERE key = ?")
        .get(alert.key);
      if (last && now - Date.parse(last.at) < RESEND_MS) continue;
      this.d.db.run("INSERT OR REPLACE INTO alert_notifications (key, last_sent_at) VALUES (?, ?)", [
        alert.key,
        new Date(now).toISOString(),
      ]);
      this.d.desktopNotifications?.push({ title: "mail-sorter", body: alert.message });
      if (this.hasWebhook())
        await this.send(this.envelope("alert", `mail-sorter : ${alert.message}`, { alert }));
    }
  }

  /** Résumé du jour, une fois par jour après l'heure réglée, seulement s'il y a eu de l'activité. */
  async dailySummary(): Promise<void> {
    const cfg = this.d.settings.get("alerts.summary", DEFAULT_SUMMARY);
    if (!cfg.enabled) return;
    const { date, hour } = localClock(this.d.now(), this.d.timezone());
    if (hour < cfg.hour || this.d.settings.get<string | null>("alerts.lastSummaryDate", null) === date)
      return;
    this.d.settings.set("alerts.lastSummaryDate", date);
    if (!this.hasWebhook() && !this.d.desktopNotifications) return;
    const summary = this.summaryOf(this.d.startOfToday());
    if (summary.mailboxes.length === 0 && summary.costOfDay === 0) return;
    const lines = summary.mailboxes.flatMap((m) => [
      `${m.name} : ${count(m.sorted, "rangé", "rangés")}, ${count(m.keptInPlace, "laissé", "laissés")} en place, ${count(m.simulated, "simulé", "simulés")}, ${m.failed} en échec`,
      ...m.byCategory.map((c) => `  ${c.category} : ${c.count}`),
    ]);
    const text = [
      `mail-sorter : résumé du ${date}`,
      ...lines,
      `Coût du jour : ${summary.costOfDay.toFixed(2)} $`,
    ].join("\n");
    const sorted = summary.mailboxes.reduce((n, m) => n + m.sorted, 0);
    const kept = summary.mailboxes.reduce((n, m) => n + m.keptInPlace, 0);
    this.d.desktopNotifications?.push({
      title: "mail-sorter : résumé du jour",
      body: `${count(sorted, "email rangé", "emails rangés")}, ${count(kept, "laissé", "laissés")} en place · coût ${summary.costOfDay.toFixed(2)} $`,
    });
    if (this.hasWebhook()) await this.send(this.envelope("daily-summary", text, { date, ...summary }));
  }

  private summaryOf(since: string) {
    type Row = { mailbox_id: number; name: string; status: string; retained: string };
    const rows = this.d.db
      .query<Row, [string]>(
        `SELECT d.mailbox_id, m.name, d.status, d.retained FROM decisions d JOIN mailboxes m ON m.id = d.mailbox_id
         WHERE d.created_at >= ? ORDER BY m.name`,
      )
      .all(since);
    const byMailbox = new Map<
      number,
      {
        id: number;
        name: string;
        sorted: number;
        keptInPlace: number;
        simulated: number;
        failed: number;
        cats: Map<string, number>;
      }
    >();
    for (const r of rows) {
      let m = byMailbox.get(r.mailbox_id);
      if (!m) {
        m = {
          id: r.mailbox_id,
          name: r.name,
          sorted: 0,
          keptInPlace: 0,
          simulated: 0,
          failed: 0,
          cats: new Map(),
        };
        byMailbox.set(r.mailbox_id, m);
      }
      if (r.status === "applied") {
        m.sorted++;
        for (const c of JSON.parse(r.retained) as { path: string }[])
          m.cats.set(c.path, (m.cats.get(c.path) ?? 0) + 1);
      } else if (r.status === "kept") m.keptInPlace++;
      else if (r.status === "simulated") m.simulated++;
      else if (r.status === "failed") m.failed++;
    }
    const costOfDay =
      this.d.db
        .query<{ s: number | null }, [string]>("SELECT SUM(cost) AS s FROM model_calls WHERE created_at >= ?")
        .get(since)?.s ?? 0;
    return {
      costOfDay,
      mailboxes: [...byMailbox.values()].map(({ cats, ...m }) => ({
        ...m,
        byCategory: [...cats.entries()]
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
      })),
    };
  }
}
