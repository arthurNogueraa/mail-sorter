import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { buildFolderTree, type FlatFolder, type FolderNode } from "../folder-tree";

type Mailbox = {
  id: number;
  name: string;
  host: string;
  port: number;
  security: "tls" | "starttls";
  username: string;
  pinnedFingerprint: string | null;
  watchedFolders: string[];
  rootFolder: string | null;
  profile: { id: number; name: string } | null;
  password: { status: string; masked: string };
  state: { status: "active" } | { status: "paused"; reason: string };
};
type TestResult =
  | { ok: true; capabilities: string[]; folders: FlatFolder[] }
  | { ok: false; kind: "untrusted-certificate"; fingerprint: string; error: string }
  | { ok: false; kind: string; error: string };

export function Mailboxes() {
  const [mailboxes, setMailboxes] = useState<Mailbox[] | null>(null);
  const [editing, setEditing] = useState<Mailbox | "new" | null>(null);
  const load = useCallback(
    async () => setMailboxes((await api<Mailbox[]>("GET", "/api/mailboxes")).data),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <div className="row between">
        <h1>Boîtes</h1>
        <button type="button" onClick={() => setEditing("new")}>
          Ajouter une Boîte
        </button>
      </div>
      {editing && (
        <MailboxForm
          mailbox={editing === "new" ? null : editing}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {mailboxes?.length === 0 && <p className="muted">Aucune Boîte pour l'instant.</p>}
      {mailboxes?.map((m) => (
        <MailboxCard key={m.id} mailbox={m} onEdit={() => setEditing(m)} onDeleted={load} />
      ))}
    </>
  );
}

function MailboxForm({ mailbox, onDone }: { mailbox: Mailbox | null; onDone: () => void }) {
  const [pinned, setPinned] = useState<string | null>(mailbox?.pinnedFingerprint ?? null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [watched, setWatched] = useState<string[]>(mailbox?.watchedFolders ?? ["INBOX"]);
  const [rootFolder, setRootFolder] = useState<string>(mailbox?.rootFolder ?? "");
  const [error, setError] = useState("");
  const [form, setForm] = useState<HTMLFormElement | null>(null);

  const settings = (f: HTMLFormElement, pin: string | null) => {
    const d = new FormData(f);
    return {
      name: String(d.get("name")),
      host: String(d.get("host")),
      port: Number(d.get("port")),
      security: String(d.get("security")),
      username: String(d.get("username")),
      password: String(d.get("password") ?? ""),
      pinnedFingerprint: pin,
    };
  };

  async function runTest(pin: string | null) {
    if (!form) return;
    const s = settings(form, pin);
    setResult(null);
    const r =
      mailbox && !s.password
        ? await api<TestResult>("POST", `/api/mailboxes/${mailbox.id}/test`)
        : await api<TestResult>("POST", "/api/mailboxes/test", s);
    setResult(r.data);
  }

  async function trust(fingerprint: string) {
    setPinned(fingerprint);
    if (mailbox) await api("PATCH", `/api/mailboxes/${mailbox.id}`, { pinnedFingerprint: fingerprint });
    await runTest(fingerprint);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const s = settings(e.currentTarget, pinned);
    const body = { ...s, watchedFolders: watched, rootFolder: rootFolder || null };
    const { password, ...rest } = body;
    const r = mailbox
      ? await api<{ error?: string }>("PATCH", `/api/mailboxes/${mailbox.id}`, password ? body : rest)
      : await api<{ error?: string }>("POST", "/api/mailboxes", body);
    r.status < 300 ? onDone() : setError(r.data?.error ?? "Enregistrement impossible.");
  }

  const folders = result?.ok ? result.folders : null;
  return (
    <form
      ref={setForm}
      className="card wide"
      onSubmit={submit}
      aria-label={mailbox ? `Modifier ${mailbox.name}` : "Nouvelle Boîte"}
    >
      <div className="grid2">
        <label>
          Nom
          <input name="name" defaultValue={mailbox?.name} required />
        </label>
        <label>
          Identifiant
          <input name="username" defaultValue={mailbox?.username} autoComplete="off" required />
        </label>
        <label>
          Serveur IMAP
          <input name="host" defaultValue={mailbox?.host} placeholder="imap.exemple.org" required />
        </label>
        <label>
          Port
          <input name="port" type="number" min={1} max={65535} defaultValue={mailbox?.port ?? 993} required />
        </label>
        <label>
          Sécurité
          <select name="security" aria-label="Sécurité" defaultValue={mailbox?.security ?? "tls"}>
            <option value="tls">TLS (port 993)</option>
            <option value="starttls">STARTTLS (port 143)</option>
          </select>
        </label>
        <label>
          {mailbox ? "Nouveau mot de passe" : "Mot de passe"}
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required={!mailbox}
            placeholder={mailbox ? "Laisser vide pour garder l'actuel" : ""}
          />
        </label>
      </div>
      {pinned && (
        <p className="muted small">
          Certificat épinglé : <code>{pinned}</code>
        </p>
      )}
      <div className="row">
        <button type="button" className="secondary" onClick={() => runTest(pinned)}>
          Tester la connexion
        </button>
      </div>
      {result && !result.ok && (
        <div className="alert" role="alert">
          <p>{result.error}</p>
          {"fingerprint" in result && (
            <>
              <p className="small">
                Empreinte SHA-256 : <code>{result.fingerprint}</code>
              </p>
              <button type="button" onClick={() => trust(result.fingerprint)}>
                Faire confiance à ce certificat
              </button>
            </>
          )}
        </div>
      )}
      {result?.ok && <p role="status">Connexion réussie. Choisissez les dossiers à surveiller.</p>}
      {folders && (
        <>
          <fieldset className="tree-box">
            <legend>Dossiers</legend>
            <p className="muted small">Cochez les Dossiers surveillés.</p>
            <ul className="tree">
              {buildFolderTree(folders).map((n) => (
                <FolderItem key={n.path} node={n} watched={watched} onToggle={setWatched} />
              ))}
            </ul>
          </fieldset>
          <label>
            Dossier racine (préfixe des dossiers créés par le tri)
            <select value={rootFolder} onChange={(e) => setRootFolder(e.target.value)}>
              <option value="">(aucun)</option>
              {folders.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit">Enregistrer</button>
        <button type="button" className="secondary" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

function FolderItem({
  node,
  watched,
  onToggle,
}: {
  node: FolderNode;
  watched: string[];
  onToggle: (next: string[]) => void;
}) {
  const checked = watched.includes(node.path);
  return (
    <li>
      <label className="check">
        <input
          type="checkbox"
          aria-label={`Surveiller ${node.path}`}
          checked={checked}
          onChange={(e) =>
            onToggle(e.target.checked ? [...watched, node.path] : watched.filter((w) => w !== node.path))
          }
        />
        {node.name}
      </label>
      {node.children.length > 0 && (
        <ul>
          {node.children.map((c) => (
            <FolderItem key={c.path} node={c} watched={watched} onToggle={onToggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

function MailboxCard({
  mailbox,
  onEdit,
  onDeleted,
}: {
  mailbox: Mailbox;
  onEdit: () => void;
  onDeleted: () => void;
}) {
  const [message, setMessage] = useState("");
  const [profiles, setProfiles] = useState<{ id: number; name: string }[]>([]);
  const [profile, setProfile] = useState(mailbox.profile);
  useEffect(() => {
    void api<{ id: number; name: string }[]>("GET", "/api/profiles").then((r) => setProfiles(r.data));
  }, []);
  async function chooseProfile(value: string) {
    const r = await api<Mailbox>("PATCH", `/api/mailboxes/${mailbox.id}`, {
      profileId: value ? Number(value) : null,
    });
    setProfile(r.data.profile);
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  async function test() {
    setMessage("Test en cours…");
    const r = (await api<TestResult>("POST", `/api/mailboxes/${mailbox.id}/test`)).data;
    setMessage(r.ok ? `Connexion réussie (${r.folders.length} dossiers).` : `Échec : ${r.error}`);
  }
  async function remove() {
    await api("DELETE", `/api/mailboxes/${mailbox.id}`);
    onDeleted();
  }
  return (
    <section className="card wide" aria-label={mailbox.name}>
      <div className="row between">
        <h2>{mailbox.name}</h2>
        <div className="row">
          <button type="button" className="secondary" onClick={test}>
            Tester
          </button>
          <button type="button" className="secondary" onClick={onEdit}>
            Modifier
          </button>
          {confirmDelete ? (
            <button type="button" className="danger" onClick={remove}>
              Confirmer la suppression
            </button>
          ) : (
            <button type="button" className="secondary" onClick={() => setConfirmDelete(true)}>
              Supprimer
            </button>
          )}
        </div>
      </div>
      <p className="muted">
        {mailbox.username} sur {mailbox.host}:{mailbox.port} (
        {mailbox.security === "tls" ? "TLS" : "STARTTLS"})
        {mailbox.pinnedFingerprint && " · certificat épinglé"} · mot de passe{" "}
        <code>{mailbox.password.masked}</code>
      </p>
      <p>
        Surveille : {mailbox.watchedFolders.join(", ")}
        {mailbox.rootFolder && <> · Dossier racine : {mailbox.rootFolder}</>}
      </p>
      <label>
        Profil actif
        <select
          aria-label="Profil actif"
          value={profile?.id ?? ""}
          onChange={(e) => chooseProfile(e.target.value)}
        >
          <option value="">Aucun (la Boîte ne trie pas)</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {profile && <p className="muted">Profil : {profile.name}</p>}
      <p>
        État :{" "}
        {mailbox.state.status === "active" ? (
          <span className="tag ok">active</span>
        ) : (
          <span className="tag">en pause : {mailbox.state.reason}</span>
        )}
      </p>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
