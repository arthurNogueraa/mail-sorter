// Préférences d'affichage enregistrées côté serveur (Réglages > Général), partagées par la barre latérale, la
// palette et les Réglages : un changement s'applique partout sans recharger.
import { useEffect, useState } from "react";
import { api } from "./api";

const CHANGED = "mail-sorter:preferences-changed";
let showImprovement = true;

/** Rubrique « Amélioration » affichée (vrai par défaut, comme côté serveur). */
export function useShowImprovement(): boolean {
  const [on, setOn] = useState(showImprovement);
  useEffect(() => {
    const sync = () => setOn(showImprovement);
    window.addEventListener(CHANGED, sync);
    void api<{ showImprovement?: boolean }>("GET", "/api/settings/general").then((r) => {
      if (r.status === 200 && typeof r.data.showImprovement === "boolean") {
        showImprovement = r.data.showImprovement;
        sync();
      }
    });
    return () => window.removeEventListener(CHANGED, sync);
  }, []);
  return on;
}

/** Affiche ou masque la rubrique ; renvoie false si le serveur a refusé. */
export async function setShowImprovement(on: boolean): Promise<boolean> {
  // Affiché tout de suite ; retour à l'état d'avant si le serveur refuse.
  const before = showImprovement;
  const apply = (value: boolean) => {
    showImprovement = value;
    window.dispatchEvent(new Event(CHANGED));
  };
  apply(on);
  const r = await api<{ showImprovement?: boolean }>("PUT", "/api/settings/general", { showImprovement: on });
  if (r.status !== 200) {
    apply(before);
    return false;
  }
  apply(r.data.showImprovement ?? on);
  return true;
}
