import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";

type Backfill = {
  id: number;
  since: string;
  status: "running" | "paused" | "cancelled" | "done";
  total: number;
  position: number;
  decided: number;
  failed: number;
  batchSize: number;
  nextBatchAt: string | null;
};
type Estimate = { count: number; estimatedTokens: number; simulation: boolean };

const STATUS: Record<Backfill["status"], string> = {
  running: "en cours",
  paused: "en pause",
  cancelled: "annulé",
  done: "terminé",
};

/** Rattrapage de l'historique d'une Boîte : estimation, lancement, progression, pause, reprise, annulation. */
export function BackfillPanel({ mailboxId, active }: { mailboxId: number; active: boolean }) {
  const [backfill, setBackfill] = useState<Backfill | null>(null);
  const [estimate, setEstimate] = useState<(Estimate & { since: string; batchSize: number }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBackfill((await api<Backfill | null>("GET", `/api/mailboxes/${mailboxId}/backfill`)).data);
  }, [mailboxId]);
  useEffect(() => {
    void load();
  }, [load]);
  // Rafraîchit la progression tant que le Rattrapage tourne.
  const running = backfill?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [running, load]);

  if (!active) return null;
  const ongoing = backfill && (backfill.status === "running" || backfill.status === "paused");

  async function estimateIt(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const since = String(f.get("since"));
    const batchSize = Number(f.get("batchSize") || 50);
    setError("");
    setBusy(true);
    const r = await api<Estimate & { error?: string }>(
      "POST",
      `/api/mailboxes/${mailboxId}/backfill/estimate`,
      { since },
    );
    setBusy(false);
    if (r.status !== 200) return setError(r.data.error ?? "Estimation impossible.");
    setEstimate({ ...r.data, since, batchSize });
  }
  async function launch() {
    if (!estimate) return;
    setBusy(true);
    const r = await api<Backfill & { error?: string }>("POST", `/api/mailboxes/${mailboxId}/backfill`, {
      since: estimate.since,
      batchSize: estimate.batchSize,
    });
    setBusy(false);
    if (r.status !== 201) return setError(r.data.error ?? "Lancement impossible.");
    setEstimate(null);
    setBackfill(r.data);
  }
  async function act(action: "pause" | "resume" | "cancel") {
    if (!backfill) return;
    setBackfill((await api<Backfill>("POST", `/api/backfills/${backfill.id}/${action}`)).data);
  }

  return (
    <section className="proposal" aria-label="Rattrapage">
      <h3>Rattrapage de l'historique</h3>
      {backfill && (
        <div>
          <p>
            Depuis le {new Date(`${backfill.since}T00:00:00`).toLocaleDateString("fr-FR")} :{" "}
            {STATUS[backfill.status]} · {backfill.position} / {backfill.total} emails ·{" "}
            {count(backfill.decided, "classé", "classés")}
            {backfill.failed ? `, ${backfill.failed} en échec` : ""}
          </p>
          <progress
            aria-label="Progression du Rattrapage"
            max={backfill.total || 1}
            value={backfill.position}
          />
          {ongoing && (
            <div className="row">
              {backfill.status === "running" ? (
                <button type="button" className="secondary" onClick={() => act("pause")}>
                  Mettre en pause
                </button>
              ) : (
                <button type="button" className="secondary" onClick={() => act("resume")}>
                  Reprendre
                </button>
              )}
              <button type="button" className="secondary" onClick={() => act("cancel")}>
                Annuler le Rattrapage
              </button>
            </div>
          )}
        </div>
      )}
      {!ongoing && (
        <form onSubmit={estimateIt} className="row">
          <label>
            Depuis le
            <input name="since" type="date" required />
          </label>
          <label>
            Taille des lots
            <input name="batchSize" type="number" min={1} max={500} defaultValue={50} />
          </label>
          <button type="submit" className="secondary" disabled={busy}>
            Estimer
          </button>
        </form>
      )}
      {estimate && !ongoing && (
        <div role="status">
          <p>
            {estimate.count} email{estimate.count > 1 ? "s" : ""} à traiter, environ{" "}
            {estimate.estimatedTokens.toLocaleString("fr-FR")} jetons envoyés au modèle. Lots de{" "}
            {estimate.batchSize}, 30 s de pause entre deux lots ; les Passages planifiés restent prioritaires.
          </p>
          {!estimate.simulation && (
            <p className="error">
              Le Mode simulation est conseillé pour un Rattrapage : vérifiez les décisions avant de déplacer
              l'historique.
            </p>
          )}
          <button type="button" onClick={launch} disabled={busy || estimate.count === 0}>
            Lancer le Rattrapage
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
