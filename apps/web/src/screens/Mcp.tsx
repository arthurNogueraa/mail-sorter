// Réglages > Connexions IA : serveur MCP pour que Claude (ou un autre assistant) conçoive les règles de tri.
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDate } from "../format";
import { LoadingPanel } from "../loading";

type Token = { id: number; name: string; createdAt: string; lastUsedAt: string | null; revoked: boolean };
type McpEvent = {
  id: number;
  token: string | null;
  tool: string;
  ok: boolean;
  detail: string | null;
  at: string;
};
type McpState = {
  enabled: boolean;
  tokens: Token[];
  events: McpEvent[];
  bridge: { command: string; dataDir: string | null } | null;
};

const TOOL_LABELS: Record<string, string> = {
  list_profiles: "a listé les règles de tri",
  get_profile: "a lu une règle de tri",
  list_templates: "a consulté les modèles de règles",
  list_decision_models: "a consulté les modèles de décision",
  list_mailboxes: "a listé les Boîtes",
  create_profile: "a créé une règle de tri",
  update_profile: "a modifié une règle de tri",
  preview_profile: "a lancé un Aperçu",
  get_improvement: "a lu les pistes d'amélioration",
};

/** Configurations à copier pour brancher un client, avec le jeton qui vient d'être créé. */
function snippets(token: string, bridge: McpState["bridge"]): { title: string; code: string }[] {
  if (bridge) {
    const dataDir = bridge.dataDir ?? "";
    return [
      {
        title: "Claude Desktop (claude_desktop_config.json)",
        code: JSON.stringify(
          {
            mcpServers: {
              "mail-sorter": {
                command: bridge.command,
                args: ["mcp", "--data-dir", dataDir],
                env: { MAIL_SORTER_MCP_TOKEN: token },
              },
            },
          },
          null,
          2,
        ),
      },
      {
        title: "Claude Code",
        code: `claude mcp add mail-sorter --env MAIL_SORTER_MCP_TOKEN=${token} -- "${bridge.command}" mcp --data-dir "${dataDir}"`,
      },
    ];
  }
  const url = `${window.location.origin}/mcp`;
  return [
    {
      title: "Claude Code",
      code: `claude mcp add --transport http mail-sorter ${url} --header "Authorization: Bearer ${token}"`,
    },
    {
      title: "Autre client MCP (HTTP)",
      code: JSON.stringify(
        { "mail-sorter": { type: "http", url, headers: { Authorization: `Bearer ${token}` } } },
        null,
        2,
      ),
    },
  ];
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="secondary small"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          },
          () => {},
        )
      }
    >
      {done ? "Copié" : "Copier"}
    </button>
  );
}

export function McpSection() {
  const [state, setState] = useState<McpState | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await api<McpState>("GET", "/api/mcp");
    if (r.status === 200) setState(r.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!state) return <LoadingPanel />;

  async function toggle(on: boolean) {
    // Affiché tout de suite ; l'état du serveur fait foi ensuite (retour en arrière si refusé).
    setState((st) => (st ? { ...st, enabled: on } : st));
    await api("PUT", "/api/mcp", { enabled: on });
    await load();
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const r = await api<{ token?: string; error?: string }>("POST", "/api/mcp/tokens", {
      name: new FormData(form).get("name"),
    });
    if (r.status !== 201 || !r.data.token) return setError(r.data.error ?? "Création impossible.");
    setError("");
    setCreated(r.data.token);
    form.reset();
    await load();
  }
  async function revoke(id: number) {
    await api("DELETE", `/api/mcp/tokens/${id}`);
    setConfirm(null);
    await load();
  }
  const active = state.tokens.filter((t) => !t.revoked);

  return (
    <>
      <section className="card wide" aria-label="Serveur MCP">
        <h2>Connexions IA</h2>
        <p className="muted">
          Laissez Claude (ou un autre assistant compatible MCP) concevoir vos règles de tri : lister, créer et
          modifier des Profils, puis les essayer sur une Boîte avec un Aperçu. L'assistant ne voit aucun mot
          de passe ni clé, ne change pas le mode de tri et ne supprime rien.
        </p>
        <label className="switch">
          <input type="checkbox" checked={state.enabled} onChange={(e) => void toggle(e.target.checked)} />
          Autoriser les connexions MCP
        </label>
      </section>

      {state.enabled && (
        <section className="card wide" aria-label="Jetons MCP">
          <h2>Jetons</h2>
          <p className="muted small">Un jeton par assistant : vous pourrez le révoquer à tout moment.</p>
          <form className="row" onSubmit={create}>
            <input
              name="name"
              aria-label="Nom du jeton"
              placeholder="ex. Claude Desktop"
              maxLength={60}
              required
            />
            <button type="submit">Créer un jeton</button>
          </form>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {created && (
            <div className="token-once" role="status" aria-label="Nouveau jeton">
              <p>
                <strong>Copiez ce jeton maintenant</strong> : il ne sera plus affiché.
              </p>
              <div className="row">
                <code data-testid="mcp-token">{created}</code>
                <Copy text={created} />
              </div>
              {snippets(created, state.bridge).map((s) => (
                <details key={s.title}>
                  <summary>{s.title}</summary>
                  <pre>{s.code}</pre>
                  <Copy text={s.code} />
                </details>
              ))}
              <button type="button" className="secondary small" onClick={() => setCreated(null)}>
                C'est noté
              </button>
            </div>
          )}
          {active.length > 0 && (
            <ul className="rows token-list">
              {active.map((t) => (
                <li key={t.id}>
                  <span className="grow">
                    <strong>{t.name}</strong>
                    <span className="muted small">
                      {" "}
                      · créé le {formatDate(t.createdAt)} ·{" "}
                      {t.lastUsedAt ? `utilisé le ${formatDate(t.lastUsedAt)}` : "jamais utilisé"}
                    </span>
                  </span>
                  {confirm === t.id ? (
                    <>
                      <button type="button" className="danger small" onClick={() => void revoke(t.id)}>
                        Confirmer la révocation
                      </button>
                      <button type="button" className="secondary small" onClick={() => setConfirm(null)}>
                        Annuler
                      </button>
                    </>
                  ) : (
                    <button type="button" className="secondary small" onClick={() => setConfirm(t.id)}>
                      Révoquer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {state.events.length > 0 && (
        <section className="card wide" aria-label="Actions des assistants">
          <h2>Dernières actions</h2>
          <ul className="rows event-list">
            {state.events.map((e) => (
              <li key={e.id}>
                <span className={`dot ${e.ok ? "ok" : "warn"}`} aria-hidden="true" />
                <span className="grow">
                  <strong>{e.token ?? "Jeton supprimé"}</strong> {TOOL_LABELS[e.tool] ?? e.tool}
                  {!e.ok && " (refusé)"}
                  {e.detail && <span className="muted small"> · {e.detail}</span>}
                </span>
                <span className="muted small">{formatDate(e.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
