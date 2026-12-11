import { useEffect, useState } from "react";
import { api } from "../api";

type Autostart = { enabled: boolean; suggest: boolean };

/** App installée : proposition, une seule fois, de lancer mail-sorter à l'ouverture de session. */
export function AutostartProposal({ refreshKey }: { refreshKey: string }) {
  const [state, setState] = useState<Autostart | null>(null);
  useEffect(() => {
    void refreshKey;
    void api<Autostart>("GET", "/api/desktop/autostart").then((r) =>
      setState(r.status === 200 ? r.data : null),
    );
  }, [refreshKey]);
  if (!state?.suggest) return null;
  async function choose(enabled: boolean) {
    setState((await api<Autostart>("PUT", "/api/desktop/autostart", { enabled })).data);
  }
  return (
    <section className="banner" aria-label="Lancement à l'ouverture de session">
      Lancer mail-sorter à l'ouverture de session, pour que le tri tourne même si vous oubliez de l'ouvrir ?{" "}
      <button type="button" className="small" onClick={() => choose(true)}>
        Oui
      </button>{" "}
      <button type="button" className="secondary small" onClick={() => choose(false)}>
        Non merci
      </button>
    </section>
  );
}

/** Réglage du lancement à l'ouverture de session (app installée). */
export function AutostartSetting() {
  const [state, setState] = useState<Autostart | null>(null);
  useEffect(() => {
    void api<Autostart>("GET", "/api/desktop/autostart").then((r) => setState(r.data));
  }, []);
  if (!state) return null;
  return (
    <section className="card wide" aria-label="Application">
      <h2>Application</h2>
      <label className="check">
        <input
          type="checkbox"
          checked={state.enabled}
          onChange={async (e) =>
            setState(
              (await api<Autostart>("PUT", "/api/desktop/autostart", { enabled: e.target.checked })).data,
            )
          }
        />
        Lancer mail-sorter à l'ouverture de session
      </label>
      <p className="muted small">
        Fermer la fenêtre ne quitte pas l'application : elle reste dans la barre de menus (ou la zone de
        notification) et continue de trier. Pour quitter, utilisez le menu de son icône.
      </p>
    </section>
  );
}
