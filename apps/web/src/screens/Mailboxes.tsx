import { count } from "@mail-sorter/core";
import { type FormEvent, useCallback, useContext, useEffect, useState } from "react";
import { api, listOf } from "../api";
import { buildFolderTree, type FlatFolder, type FolderNode } from "../folder-tree";
import { formatDate } from "../format";
import { Icon } from "../icons";
import { EmptyIllustration } from "../illustrations";
import { imapPresetFor } from "../imap-presets";
import { BusyButton, Skeleton, TaskProgress } from "../loading";
import { ScreenCommands } from "../shell";
import { FREQUENCIES, SORT_MODE_HELP, SORT_MODE_LABELS, SORT_MODES, type SortMode } from "../sort-modes";
import { cancelTask, followTask, type TaskView } from "../tasks";
import { BackfillPanel } from "./Backfill";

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
  simulation: boolean;
  mode: SortMode;
  schedule: string;
  active: boolean;
  password: { status: string; masked: string };
  state: { status: "active" } | { status: "paused"; reason: string };
  nextRunAt: string | null;
};
type SimulatedItem = {
  id: number;
  subject: string;
  folder: string;
  stillValid: boolean;
  action: { kind: "move"; folder: string[] } | { kind: "stay" };
};
type TestResult =
  | { ok: true; capabilities: string[]; folders: FlatFolder[] }
  | { ok: false; kind: "untrusted-certificate"; fingerprint: string; error: string }
  | { ok: false; kind: string; error: string };

export function Mailboxes() {
  const [mailboxes, setMailboxes] = useState<Mailbox[] | null>(null);
  const [editing, setEditing] = useState<Mailbox | "new" | null>(null);
  const load = useCallback(
    async () => setMailboxes(listOf<Mailbox>((await api<Mailbox[]>("GET", "/api/mailboxes")).data)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // Palette ⌘K : changer le mode de chaque Boîte sans passer par sa carte.
  const setCommands = useContext(ScreenCommands);
  useEffect(() => {
    setCommands(
      (mailboxes ?? []).flatMap((m) =>
        SORT_MODES.filter((mode) => mode !== m.mode).map((mode) => ({
          id: `mode-${m.id}-${mode}`,
          label: `${m.name} : passer en ${SORT_MODE_LABELS[mode]}`,
          hint: "Mode de tri",
          run: () => void api("PATCH", `/api/mailboxes/${m.id}`, { mode }).then(load),
        })),
      ),
    );
    return () => setCommands([]);
  }, [mailboxes, load, setCommands]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Boîtes</h1>
          <p className="muted">Les comptes email que Krino surveille et range.</p>
        </div>
        {editing !== "new" && (
          <button type="button" onClick={() => setEditing("new")}>
            Ajouter une Boîte
          </button>
        )}
      </header>
      {editing && (
        <MailboxForm
          mailbox={editing === "new" ? null : editing}
          onDone={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {mailboxes === null && <Skeleton rows={2} />}
      {mailboxes?.length === 0 && !editing && (
        <section className="empty-state">
          <EmptyIllustration kind="mailboxes" />
          <h2>Aucune Boîte pour l'instant</h2>
          <p className="muted">
            Ajoutez un compte email : votre adresse et votre mot de passe suffisent le plus souvent.
          </p>
          <button type="button" onClick={() => setEditing("new")}>
            Ajouter ma première Boîte
          </button>
        </section>
      )}
      {mailboxes?.map((m) => (
        <MailboxCard key={m.id} mailbox={m} onEdit={() => setEditing(m)} onChanged={load} />
      ))}
    </>
  );
}

/**
 * Ajout ou modification d'une Boîte, en étapes : 1. Connexion (adresse, mot de passe ; serveur déduit de
 * l'adresse pour les fournisseurs courants), 2. Dossiers à surveiller (après un test réussi), 3. Enregistrer.
 */
export function MailboxForm({ mailbox, onDone }: { mailbox: Mailbox | null; onDone: () => void }) {
  const [pinned, setPinned] = useState<string | null>(mailbox?.pinnedFingerprint ?? null);
  const [result, setResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [watched, setWatched] = useState<string[]>(mailbox?.watchedFolders ?? ["INBOX"]);
  const [rootFolder, setRootFolder] = useState<string>(mailbox?.rootFolder ?? "");
  const [error, setError] = useState("");
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const [username, setUsername] = useState(mailbox?.username ?? "");
  const [name, setName] = useState(mailbox?.name ?? "");
  const [host, setHost] = useState(mailbox?.host ?? "");
  const [port, setPort] = useState(String(mailbox?.port ?? 993));
  const [security, setSecurity] = useState<string>(mailbox?.security ?? "tls");
  // Serveur proposé d'après l'adresse, tant que l'utilisateur ne l'a pas saisi lui-même.
  const [hostTouched, setHostTouched] = useState(Boolean(mailbox));
  const preset = imapPresetFor(username);

  function onUsername(value: string) {
    setUsername(value);
    const p = imapPresetFor(value);
    if (p && !hostTouched) {
      setHost(p.host);
      setPort(String(p.port));
      setSecurity(p.security);
    }
  }

  const settings = (f: HTMLFormElement, pin: string | null) => {
    const d = new FormData(f);
    return {
      name: name.trim() || username.trim(),
      host: host.trim(),
      port: Number(port),
      security,
      username: username.trim(),
      password: String(d.get("password") ?? ""),
      pinnedFingerprint: pin,
    };
  };

  async function runTest(pin: string | null) {
    if (!form) return;
    const s = settings(form, pin);
    setResult(null);
    setTesting(true);
    const r =
      mailbox && !s.password
        ? await api<TestResult>("POST", `/api/mailboxes/${mailbox.id}/test`)
        : await api<TestResult>("POST", "/api/mailboxes/test", s);
    setTesting(false);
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
  const connected = Boolean(folders) || Boolean(mailbox);
  return (
    <form
      ref={setForm}
      className="card wide mailbox-form"
      onSubmit={submit}
      aria-label={mailbox ? `Modifier ${mailbox.name}` : "Nouvelle Boîte"}
    >
      <h2>{mailbox ? `Modifier « ${mailbox.name} »` : "Ajouter une Boîte"}</h2>
      <ol className="form-steps">
        <li className="step" data-done={folders ? "" : undefined}>
          <h3>Connexion</h3>
          <div className="grid2">
            <label>
              Identifiant (souvent l'adresse email)
              <input
                name="username"
                value={username}
                onChange={(e) => onUsername(e.target.value)}
                autoComplete="off"
                placeholder="vous@exemple.fr"
                required
              />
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
          {preset && (
            <p className="hint">
              {preset.label} reconnu : serveur rempli automatiquement.{preset.note ? ` ${preset.note}` : ""}
            </p>
          )}
          <details className="server-details" open={!preset || Boolean(mailbox)}>
            <summary>Réglages du serveur</summary>
            <div className="grid2">
              <label>
                Serveur IMAP
                <input
                  name="host"
                  value={host}
                  onChange={(e) => {
                    setHostTouched(true);
                    setHost(e.target.value);
                  }}
                  placeholder="imap.exemple.org"
                  required
                />
              </label>
              <label>
                Port
                <input
                  name="port"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  required
                />
              </label>
              <label>
                Sécurité
                <select
                  name="security"
                  aria-label="Sécurité"
                  value={security}
                  onChange={(e) => setSecurity(e.target.value)}
                >
                  <option value="tls">TLS (port 993)</option>
                  <option value="starttls">STARTTLS (port 143)</option>
                </select>
              </label>
              <label>
                Nom
                <input
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={username || "ex. Perso"}
                />
              </label>
            </div>
            {pinned && (
              <p className="muted small">
                Certificat épinglé : <code>{pinned}</code>
              </p>
            )}
          </details>
          <div className="row">
            <BusyButton
              className={folders ? "secondary" : undefined}
              onClick={() => runTest(pinned)}
              busy={testing}
              busyLabel="Test en cours…"
            >
              Tester la connexion
            </BusyButton>
            {result?.ok && (
              <span role="status" className="ok-text">
                Connexion réussie. Choisissez les dossiers à surveiller.
              </span>
            )}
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
        </li>
        <li className="step" data-disabled={folders ? undefined : ""}>
          <h3>Dossiers à surveiller</h3>
          {folders ? (
            <>
              <fieldset className="tree-box">
                <legend>Dossiers</legend>
                <p className="muted small">Les nouveaux emails de ces dossiers seront triés.</p>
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
          ) : (
            <p className="muted small">
              {mailbox
                ? `Surveille : ${watched.join(", ")}. Testez la connexion pour changer de dossiers.`
                : "Disponible après un test de connexion réussi."}
            </p>
          )}
        </li>
      </ol>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={!connected}>
          Enregistrer
        </button>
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

/** État d'une Boîte en un mot, du plus bloquant au plus normal. */
function mailboxState(m: Mailbox, mode: SortMode, hasProfile: boolean): { tone: string; label: string } {
  if (m.state.status === "paused")
    return { tone: "warn", label: `En pause : ${m.state.reason.replace(/\.$/, "")}` };
  if (!hasProfile) return { tone: "warn", label: "Sans Profil" };
  if (!m.active) return { tone: "off", label: "Non activée" };
  if (mode === "simulation") return { tone: "sim", label: "Simulation" };
  if (mode === "review") return { tone: "sim", label: "Avec validation" };
  return { tone: "ok", label: "Tri automatique" };
}

function MailboxCard({
  mailbox,
  onEdit,
  onChanged,
}: {
  mailbox: Mailbox;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const [message, setMessage] = useState("");
  const [profiles, setProfiles] = useState<{ id: number; name: string }[]>([]);
  const [profile, setProfile] = useState(mailbox.profile);
  const [running, setRunning] = useState(false);
  const [task, setTask] = useState<TaskView | null>(null);
  const [testing, setTesting] = useState(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  useEffect(() => {
    void api<{ id: number; name: string }[]>("GET", "/api/profiles").then((r) => setProfiles(r.data));
    void api<{ status: string } | null>("GET", `/api/mailboxes/${mailbox.id}/backfill`).then((r) =>
      setBackfillOpen(r.data?.status === "running" || r.data?.status === "paused"),
    );
  }, [mailbox.id]);
  async function chooseProfile(value: string) {
    const r = await api<Mailbox>("PATCH", `/api/mailboxes/${mailbox.id}`, {
      profileId: value ? Number(value) : null,
    });
    setProfile(r.data.profile);
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [mode, setMode] = useState<SortMode>(mailbox.mode);
  const [schedule, setSchedule] = useState(mailbox.schedule);
  const [pending, setPending] = useState<SimulatedItem[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  async function chooseMode(next: SortMode) {
    const before = mode;
    setMode(next);
    const r = await api<Mailbox & { error?: string }>("PATCH", `/api/mailboxes/${mailbox.id}`, {
      mode: next,
    });
    if (r.status !== 200) {
      setMode(before);
      return setMessage(r.data.error ?? "Changement de mode impossible.");
    }
    setMode(r.data.mode);
    if (next === "simulation" || before !== "simulation") return setPending(null);
    // En quittant la simulation, proposer d'appliquer les décisions simulées encore valables.
    setMessage("Recherche des décisions simulées…");
    const list = await api<SimulatedItem[]>("GET", `/api/mailboxes/${mailbox.id}/simulated`);
    const items = Array.isArray(list.data) ? list.data : [];
    setMessage("");
    if (items.length === 0) return;
    setPending(items);
    setSelected(new Set(items.filter((i) => i.stillValid).map((i) => i.id)));
  }
  async function applySelection() {
    const r = await api<{ applied: number; kept: number; movedByUser: number; failed: number }>(
      "POST",
      `/api/mailboxes/${mailbox.id}/apply-simulated`,
      { ids: [...selected] },
    );
    setPending(null);
    const s = r.data;
    setMessage(
      count(s.applied, "email rangé", "emails rangés") +
        (s.kept ? `, ${count(s.kept, "laissé", "laissés")} en place` : "") +
        (s.movedByUser ? `, ${count(s.movedByUser, "déjà déplacé", "déjà déplacés")} à la main` : "") +
        (s.failed ? `, ${s.failed} en échec` : "") +
        ".",
    );
  }
  async function test() {
    setMessage("");
    setTesting(true);
    const r = (await api<TestResult>("POST", `/api/mailboxes/${mailbox.id}/test`)).data;
    setTesting(false);
    setMessage(r.ok ? `Connexion réussie (${r.folders.length} dossiers).` : `Échec : ${r.error}`);
  }
  async function sortNow() {
    setRunning(true);
    setMessage("");
    // Tri en tâche de fond : l'app reste utilisable, la progression s'affiche, on peut l'arrêter.
    const r = await followTask<{ examined?: number; decided?: number; remaining?: number; error?: string }>(
      await api("POST", `/api/mailboxes/${mailbox.id}/passages`),
      setTask,
    );
    setRunning(false);
    setTask(null);
    const stopped = r.task?.status === "cancelled";
    setMessage(
      r.status === 200
        ? `${stopped ? "Tri arrêté" : "Passage terminé"} : ${count(r.data.examined ?? 0, "email examiné", "emails examinés")}, ${count(r.data.decided ?? 0, "classé", "classés")}.${stopped && r.data.remaining ? ` ${count(r.data.remaining, "email reste", "emails restent")} pour le prochain tri.` : ""}`
        : `Tri impossible : ${r.data.error}`,
    );
    onChanged();
  }
  async function remove() {
    await api("DELETE", `/api/mailboxes/${mailbox.id}`);
    onChanged();
  }
  async function chooseSchedule(cron: string) {
    const before = schedule;
    setSchedule(cron);
    const r = await api<Mailbox & { error?: string }>("PATCH", `/api/mailboxes/${mailbox.id}`, {
      schedule: cron,
    });
    if (r.status !== 200) {
      setSchedule(before);
      return setMessage(r.data.error ?? "Fréquence invalide.");
    }
    onChanged();
  }
  const state = mailboxState(mailbox, mode, Boolean(profile));
  return (
    <section className="card wide mailbox-card" aria-label={mailbox.name}>
      <header className="mailbox-head">
        <span className={`dot ${state.tone}`} aria-hidden="true" />
        <div className="grow">
          <h2>{mailbox.name}</h2>
          <p className="muted small">
            {mailbox.username} · {mailbox.host}:{mailbox.port} (
            {mailbox.security === "tls" ? "TLS" : "STARTTLS"})
            {mailbox.pinnedFingerprint && " · certificat épinglé"} · mot de passe{" "}
            <code>{mailbox.password.masked}</code>
          </p>
        </div>
        <span className={`pill ${state.tone}`}>{state.label}</span>
      </header>

      <dl className="facts">
        <div>
          <dt>Profil actif</dt>
          <dd>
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
          </dd>
        </div>
        <div className="span2">
          <dt>Mode de tri</dt>
          <dd>
            <fieldset className="segmented" aria-label="Mode de tri">
              {SORT_MODES.map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => void chooseMode(m)}>
                  {SORT_MODE_LABELS[m]}
                </button>
              ))}
            </fieldset>
            <span className="muted small">{SORT_MODE_HELP[mode]}</span>
          </dd>
        </div>
        <div>
          <dt>Fréquence</dt>
          <dd>
            <FrequencyPicker value={schedule} onChange={(v) => void chooseSchedule(v)} />
          </dd>
        </div>
        <div>
          <dt>Surveille</dt>
          <dd>
            {mailbox.watchedFolders.join(", ")}
            {mailbox.rootFolder && (
              <span className="muted small"> · Dossier racine : {mailbox.rootFolder}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Prochain passage</dt>
          <dd>{mailbox.active && profile ? formatDate(mailbox.nextRunAt) : "—"}</dd>
        </div>
      </dl>

      {pending && (
        <section className="proposal" aria-label="Décisions simulées à appliquer">
          <p>
            Vous quittez la simulation. Voulez-vous appliquer les décisions prises pendant la simulation ? Les
            emails déplacés entre-temps ne peuvent plus l'être.
          </p>
          <ul className="models">
            {pending.map((d) => (
              <li key={d.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    aria-label={`Appliquer « ${d.subject} »`}
                    disabled={!d.stillValid}
                    checked={selected.has(d.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(d.id);
                      else next.delete(d.id);
                      setSelected(next);
                    }}
                  />
                  {d.subject}
                </label>
                <span className="muted small">
                  {d.stillValid
                    ? d.action.kind === "move"
                      ? `→ ${d.action.folder.join("/")}`
                      : "reste en place"
                    : "déplacé entre-temps"}
                </span>
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" onClick={applySelection} disabled={selected.size === 0}>
              Appliquer la sélection
            </button>
            <button type="button" className="secondary" onClick={() => setPending(null)}>
              Ne rien appliquer
            </button>
          </div>
        </section>
      )}
      {/* Action ponctuelle : repliée, sauf si un Rattrapage est en cours ou en pause. */}
      <details className="backfill-details" open={backfillOpen}>
        <summary>Rattraper l'historique (emails arrivés avant l'activation)</summary>
        <BackfillPanel mailboxId={mailbox.id} active={mailbox.active} />
      </details>
      <footer className="row mailbox-actions">
        {mailbox.active && profile && !running && (
          <button type="button" className="secondary" onClick={sortNow}>
            Trier maintenant
          </button>
        )}
        {running && (
          <TaskProgress
            task={task}
            label="Tri en cours"
            onCancel={task ? () => void cancelTask(task.id) : undefined}
          />
        )}
        <BusyButton className="secondary" onClick={test} busy={testing} busyLabel="Test en cours…">
          Tester
        </BusyButton>
        <button type="button" className="secondary" onClick={onEdit}>
          Modifier
        </button>
        {confirmDelete ? (
          <>
            <button type="button" className="danger" onClick={remove}>
              Confirmer la suppression
            </button>
            <button type="button" className="link" onClick={() => setConfirmDelete(false)}>
              Garder
            </button>
          </>
        ) : (
          <button type="button" className="link danger-link" onClick={() => setConfirmDelete(true)}>
            Supprimer
          </button>
        )}
        {message && (
          <span role="status" className="muted small">
            {message}
          </span>
        )}
      </footer>
    </section>
  );
}

/** Fréquence de tri en langage clair ; une expression cron reste possible (« Personnalisée… »). */
function FrequencyPicker({ value, onChange }: { value: string; onChange: (cron: string) => void }) {
  const known = FREQUENCIES.some((f) => f.cron === value.trim());
  const [custom, setCustom] = useState(!known);
  const [draft, setDraft] = useState(value);
  return (
    <div className="frequency">
      <select
        aria-label="Fréquence de tri"
        value={custom ? "custom" : value}
        onChange={(e) => {
          if (e.target.value === "custom") return setCustom(true);
          setCustom(false);
          onChange(e.target.value);
        }}
      >
        {FREQUENCIES.map((f) => (
          <option key={f.cron} value={f.cron}>
            {f.label}
          </option>
        ))}
        <option value="custom">Personnalisée (cron)…</option>
      </select>
      {custom && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            onChange(draft.trim());
          }}
        >
          <input
            aria-label="Expression cron"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="*/15 * * * *"
            spellCheck={false}
          />
          <button type="submit" className="secondary small">
            Appliquer
          </button>
        </form>
      )}
    </div>
  );
}
