import { type FormEvent, useState } from "react";
import { api } from "../api";
import { FilePicker } from "../file-picker";

/** Champs de ré-authentification : mot de passe admin, et code TOTP si la double authentification est active. */
function Reauth({ totp, desktop = false }: { totp: boolean; desktop?: boolean }) {
  // App installée : pas de compte admin, la session du système protège l'accès.
  if (desktop) return null;
  return (
    <>
      <label>
        Mot de passe administrateur
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {totp && (
        <label>
          Code de double authentification
          <input name="totpCode" inputMode="numeric" pattern="\d{6}" autoComplete="one-time-code" required />
        </label>
      )}
    </>
  );
}

async function postForm(path: string, form: FormData): Promise<{ status: number; data: { error?: string } }> {
  const res = await fetch(path, { method: "POST", body: form, credentials: "same-origin" });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** Restauration d'une sauvegarde complète. `setupCode` : sur une installation vierge, sans compte admin. */
export function RestoreForm({
  desktop = false,
  mode,
  totp = false,
  onDone,
}: {
  desktop?: boolean;
  mode: "setup" | "admin";
  totp?: boolean;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const r = await postForm("/api/backup/restore", new FormData(e.currentTarget));
    setBusy(false);
    if (r.status !== 200) return setError(r.data.error ?? "Restauration impossible.");
    onDone();
  }
  return (
    <form className="card wide" aria-label="Restaurer une sauvegarde" onSubmit={submit}>
      <h2>Restaurer une sauvegarde</h2>
      <p className="muted small">
        {mode === "setup"
          ? "Reprenez une installation existante (Docker ou app installée). Vous vous connecterez ensuite avec le mot de passe administrateur de la sauvegarde."
          : "Toutes les données actuelles sont remplacées par celles de la sauvegarde. Vous serez déconnecté et vous vous reconnecterez avec le mot de passe de la sauvegarde."}
      </p>
      <FilePicker
        label="Fichier de sauvegarde (.msbackup)"
        name="file"
        accept=".msbackup,application/octet-stream"
        required
      />
      <label>
        Phrase de passe de la sauvegarde
        <input name="passphrase" type="password" autoComplete="off" required />
      </label>
      {mode === "setup" ? (
        <label>
          Code de configuration
          <input name="setupCode" autoComplete="off" placeholder="XXXX-XXXX-XXXX" required />
        </label>
      ) : (
        <Reauth totp={totp} desktop={desktop} />
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Restauration…" : "Restaurer"}
      </button>
    </form>
  );
}

/** Sauvegarde complète : un fichier chiffré par une phrase de passe, et restauration. */
export function BackupSection({
  totp,
  desktop = false,
  onRestored,
}: {
  totp: boolean;
  desktop?: boolean;
  onRestored: () => void;
}) {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function exportIt(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (f.get("passphrase") !== f.get("confirm")) return setError("Les deux phrases de passe diffèrent.");
    const res = await fetch("/api/backup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        password: f.get("password"),
        totpCode: f.get("totpCode") ?? undefined,
        passphrase: f.get("passphrase"),
      }),
    });
    if (!res.ok)
      return setError(
        ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Sauvegarde impossible.",
      );
    const name =
      /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "krino.msbackup";
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    form.reset();
    setError("");
    setMessage(
      `Sauvegarde téléchargée : ${name}. Gardez la phrase de passe en lieu sûr : sans elle, le fichier est illisible.`,
    );
  }
  return (
    <>
      <form className="card wide" aria-label="Sauvegarde complète" onSubmit={exportIt}>
        <h2>Sauvegarde complète</h2>
        <p className="muted small">
          Un seul fichier contient toute l'installation (Boîtes, Fournisseurs, Profils, journal, réglages et
          secrets), chiffré par la phrase de passe choisie ici. Il permet de restaurer ou de passer de Docker
          à l'app installée.
        </p>
        <label>
          Phrase de passe (12 caractères minimum)
          <input name="passphrase" type="password" minLength={12} autoComplete="new-password" required />
        </label>
        <label>
          Confirmer la phrase de passe
          <input name="confirm" type="password" minLength={12} autoComplete="new-password" required />
        </label>
        <Reauth totp={totp} desktop={desktop} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <button type="submit">Télécharger la sauvegarde</button>
      </form>
      <RestoreForm mode="admin" totp={totp} desktop={desktop} onDone={onRestored} />
    </>
  );
}

/** Rotation de la clé maîtresse : tous les secrets sont re-chiffrés avec une nouvelle clé. */
export function RotateKey({ totp, desktop = false }: { totp: boolean; desktop?: boolean }) {
  const [message, setMessage] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const r = await api<{ ok?: boolean; error?: string }>("POST", "/api/security/rotate-key", {
      password: f.get("password"),
      totpCode: f.get("totpCode") ?? undefined,
    });
    form.reset();
    setMessage(
      r.status === 200
        ? "Clé maîtresse renouvelée : tous les secrets ont été re-chiffrés."
        : (r.data.error ?? "Échec."),
    );
  }
  return (
    <form aria-label="Clé maîtresse" className="setting-form" onSubmit={submit}>
      <h2>Renouveler la clé maîtresse</h2>
      <p className="muted">
        À faire si la clé a pu être copiée : tous les secrets sont chiffrés à nouveau avec une clé neuve.
        Refaites ensuite une sauvegarde complète.
      </p>
      <Reauth totp={totp} desktop={desktop} />
      <button type="submit" className="secondary">
        Renouveler la clé maîtresse
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
