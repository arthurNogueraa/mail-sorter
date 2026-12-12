// État de la connexion au serveur, partagé par toute l'interface. Une requête qui n'aboutit pas passe l'état à
// « perdu » ; on sonde alors /api/health jusqu'au retour du serveur, puis on prévient les écrans pour qu'ils
// rechargent leurs données.
type Listener = (online: boolean) => void;

const PROBE_MS = 2000;

class Connection {
  online = true;
  private listeners = new Set<Listener>();
  private reconnectListeners = new Set<() => void>();
  private probing: ReturnType<typeof setTimeout> | null = null;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Appelé quand le serveur revient après une coupure. */
  onReconnect(fn: () => void): () => void {
    this.reconnectListeners.add(fn);
    return () => this.reconnectListeners.delete(fn);
  }

  reportFailure() {
    if (this.online) {
      this.online = false;
      for (const l of this.listeners) l(false);
    }
    this.scheduleProbe();
  }

  reportSuccess() {
    if (this.online) return;
    this.online = true;
    if (this.probing) clearTimeout(this.probing);
    this.probing = null;
    for (const l of this.listeners) l(true);
    for (const l of this.reconnectListeners) l();
  }

  private scheduleProbe() {
    if (this.probing) return;
    this.probing = setTimeout(async () => {
      this.probing = null;
      const ok = await fetch("/api/health", { cache: "no-store" }).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) this.reportSuccess();
      else this.scheduleProbe();
    }, PROBE_MS);
  }
}

export const connection = new Connection();
