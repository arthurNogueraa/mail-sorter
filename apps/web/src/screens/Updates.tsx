import { useEffect, useState } from "react";
import { api } from "../api";

type Updates = {
  current: string;
  enabled: boolean;
  checkable: boolean;
  available: boolean;
  latest: { version: string; url: string; publishedAt: string | null } | null;
  checkedAt: string | null;
};

/** Bandeau : une nouvelle version est disponible (lien vers ses notes). */
export function UpdateBanner({ desktop }: { desktop: boolean }) {
  const [u, setU] = useState<Updates | null>(null);
  useEffect(() => {
    void api<Updates>("GET", "/api/updates").then((r) => setU(r.data));
  }, []);
  if (!u?.available || !u.latest) return null;
  return (
    <section className="banner info" aria-label="Nouvelle version">
      Nouvelle version {u.latest.version} disponible (vous avez la {u.current}).{" "}
      <a href={u.latest.url} target="_blank" rel="noopener noreferrer">
        Notes de version
      </a>
      {desktop
        ? " · L'application propose de l'installer depuis le menu de son icône."
        : " · Mise à jour Docker : docker compose pull && docker compose up -d"}
    </section>
  );
}

/** Réglage : vérifier les nouvelles versions (une fois par jour, auprès de GitHub). */
export function UpdatesSetting() {
  const [u, setU] = useState<Updates | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    void api<Updates>("GET", "/api/updates").then((r) => setU(r.data));
  }, []);
  if (!u) return null;
  async function toggle(enabled: boolean) {
    await api("PUT", "/api/settings/updates", { enabled });
    setU((await api<Updates>("GET", "/api/updates")).data);
  }
  async function checkNow() {
    const r = (await api<Updates>("POST", "/api/updates/check")).data;
    setU(r);
    setMessage(r.available ? `Version ${r.latest?.version} disponible.` : "Vous avez la dernière version.");
  }
  return (
    <section className="card wide" aria-label="Mises à jour">
      <h2>Mises à jour</h2>
      <p>Version installée : {u.current}</p>
      {u.checkable ? (
        <>
          <label className="check">
            <input type="checkbox" checked={u.enabled} onChange={(e) => toggle(e.target.checked)} />
            Vérifier les nouvelles versions (une fois par jour, auprès de GitHub ; aucune donnée envoyée)
          </label>
          <button type="button" className="secondary" disabled={!u.enabled} onClick={checkNow}>
            Vérifier maintenant
          </button>
          {u.checkedAt && (
            <p className="muted small">
              Dernière vérification : {new Date(u.checkedAt).toLocaleString("fr-FR")}
            </p>
          )}
          {message && <p role="status">{message}</p>}
        </>
      ) : (
        <p className="muted">
          Version de développement : la vérification des mises à jour n'est pas disponible.
        </p>
      )}
    </section>
  );
}
