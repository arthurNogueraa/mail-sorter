// Filets de sécurité de l'interface : une erreur d'affichage n'efface que l'écran concerné, et une coupure du
// serveur est signalée par un bandeau jusqu'à son retour.
import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react";
import { connection } from "./connection";

type BoundaryProps = {
  children: ReactNode;
  /** Change de valeur quand l'utilisateur navigue : l'écran en erreur est alors réessayé. */
  resetKey?: unknown;
  /** Plein écran (racine de l'app) plutôt que dans la zone de contenu. */
  fullPage?: boolean;
};

export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Erreur d'affichage", error, info.componentStack);
  }

  componentDidUpdate(prev: BoundaryProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const body = (
      <section className="card screen-error" role="alert" aria-label="Erreur d'affichage">
        <h1>Cet écran a rencontré un problème</h1>
        <p className="muted">
          Le reste de l'application fonctionne. Réessayez ; si le problème revient, rechargez la fenêtre.
        </p>
        <details>
          <summary>Détail technique</summary>
          <pre>{this.state.error.message}</pre>
        </details>
        <div className="row">
          <button type="button" onClick={() => this.setState({ error: null })}>
            Réessayer
          </button>
          <button type="button" className="secondary" onClick={() => window.location.reload()}>
            Recharger la fenêtre
          </button>
        </div>
      </section>
    );
    return this.props.fullPage ? <main className="center">{body}</main> : body;
  }
}

/** Bandeau affiché tant que le serveur ne répond plus. */
export function ConnectionBanner() {
  const [online, setOnline] = useState(connection.online);
  useEffect(() => connection.subscribe(setOnline), []);
  if (online) return null;
  return (
    <div className="banner error connection-lost" role="alert">
      Connexion au serveur perdue. Nouvelle tentative automatique…
    </div>
  );
}

/** Nombre qui augmente à chaque retour du serveur : à mettre en `key` pour recharger un écran. */
export function useReconnectCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => connection.onReconnect(() => setN((x) => x + 1)), []);
  return n;
}
