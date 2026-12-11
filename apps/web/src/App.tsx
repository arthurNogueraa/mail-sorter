import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type AuthStatus, api } from "./api";
import { AutostartProposal } from "./screens/Autostart";
import { RestoreForm, RotateKey } from "./screens/Backup";
import { BenchScreen } from "./screens/Bench";
import { DashboardScreen } from "./screens/Dashboard";
import { JournalScreen } from "./screens/Journal";
import { Mailboxes } from "./screens/Mailboxes";
import { OnboardingScreen, type OnboardingState } from "./screens/Onboarding";
import { Profiles } from "./screens/Profiles";
import { Providers } from "./screens/Providers";
import { SettingsScreen } from "./screens/Settings";
import { SurveillanceScreen } from "./screens/Surveillance";
import { UpdateBanner } from "./screens/Updates";
import { AccueilPrototype, prototypeVariant } from "./prototype/Prototype";

type ErrorBody = { error?: string; totpRequired?: boolean };

export function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const refresh = useCallback(
    async () => setStatus((await api<AuthStatus>("GET", "/api/auth/status")).data),
    [],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!status) return <main className="center">Chargement…</main>;
  // PROTOTYPE : ?variant=A|B|C remplace l'accueil (branche prototype/ux-accueil uniquement).
  const variant = prototypeVariant();
  if (variant && status.authenticated) return <AccueilPrototype variant={variant} />;
  return (
    <>
      {status.insecureTransport && (
        <div className="banner" role="alert">
          Connexion non chiffrée : placez mail-sorter derrière un reverse proxy HTTPS avant de l'exposer.
        </div>
      )}
      {status.setupRequired ? (
        <Setup onDone={refresh} />
      ) : !status.authenticated ? (
        <Login onDone={refresh} />
      ) : (
        <Home status={status} onChange={refresh} />
      )}
    </>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);
  if (restored) {
    return (
      <main className="center">
        <section className="card" aria-label="Sauvegarde restaurée">
          <h1>Sauvegarde restaurée</h1>
          <p>Connectez-vous avec le mot de passe administrateur de l'installation sauvegardée.</p>
          <button type="button" onClick={onDone}>
            Aller à la connexion
          </button>
        </section>
      </main>
    );
  }
  if (restoring) {
    return (
      <main className="center">
        <RestoreForm mode="setup" onDone={() => setRestored(true)} />
        <button type="button" className="link" onClick={() => setRestoring(false)}>
          Revenir à la création du compte
        </button>
      </main>
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("password") !== f.get("confirm")) return setError("Les deux mots de passe diffèrent.");
    const r = await api<ErrorBody>("POST", "/api/auth/setup", {
      setupCode: f.get("setupCode"),
      password: f.get("password"),
    });
    r.status === 201 ? onDone() : setError(r.data?.error ?? "Erreur inattendue.");
  }
  return (
    <main className="center">
      <form className="card" onSubmit={submit}>
        <h1>Bienvenue dans mail-sorter</h1>
        <p className="muted">
          Saisissez le code de configuration affiché dans les logs du serveur, puis choisissez le mot de passe
          administrateur.
        </p>
        <label>
          Code de configuration
          <input name="setupCode" autoComplete="off" placeholder="XXXX-XXXX-XXXX" required />
        </label>
        <label>
          Mot de passe administrateur
          <input name="password" type="password" minLength={12} autoComplete="new-password" required />
        </label>
        <label>
          Confirmer le mot de passe
          <input name="confirm" type="password" minLength={12} autoComplete="new-password" required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit">Créer le compte</button>
        <button type="button" className="link" onClick={() => setRestoring(true)}>
          Restaurer une sauvegarde à la place
        </button>
      </form>
    </main>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState("");
  const [needTotp, setNeedTotp] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api<ErrorBody>("POST", "/api/auth/login", {
      password: f.get("password"),
      totp: f.get("totp") || undefined,
    });
    if (r.status === 200) return onDone();
    if (r.data?.totpRequired) setNeedTotp(true);
    setError(r.data?.error ?? "Erreur inattendue.");
  }
  return (
    <main className="center">
      <form className="card" onSubmit={submit}>
        <h1>Connexion</h1>
        <label>
          Mot de passe
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {needTotp && (
          <label>
            Code de double authentification
            <input name="totp" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required />
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit">Se connecter</button>
      </form>
    </main>
  );
}

const SCREENS = [
  { hash: "#/", label: "Tableau de bord" },
  { hash: "#/journal", label: "Journal" },
  { hash: "#/boites", label: "Boîtes" },
  { hash: "#/profils", label: "Profils" },
  { hash: "#/fournisseurs", label: "Fournisseurs" },
  { hash: "#/banc", label: "Banc d'essai" },
  { hash: "#/surveillance", label: "À surveiller" },
  { hash: "#/reglages", label: "Réglages" },
  { hash: "#/securite", label: "Sécurité" },
] as const;

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash || "#/");
  useEffect(() => {
    const on = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
}

type Alert = { key: string; severity: "warning" | "error"; message: string };

/** Alertes en cours, rafraîchies toutes les 30 s (et à chaque changement d'écran). */
function useAlerts(hash: string): Alert[] {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(() => {
    void hash;
    const load = () =>
      void api<Alert[]>("GET", "/api/alerts").then((r) => setAlerts(Array.isArray(r.data) ? r.data : []));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [hash]);
  return alerts;
}

function Home({ status, onChange }: { status: AuthStatus; onChange: () => void }) {
  const hash = useHash();
  const alerts = useAlerts(hash);
  const [onboarding, setOnboarding] = useState<OnboardingState | null>(null);
  const loadOnboarding = useCallback(async () => {
    setOnboarding((await api<OnboardingState>("GET", "/api/onboarding")).data);
  }, []);
  useEffect(() => {
    void api<OnboardingState>("GET", "/api/onboarding").then((r) => {
      setOnboarding(r.data);
      // Premier lancement : l'assistant s'ouvre tant qu'il n'est ni terminé ni fermé.
      if (!r.data.complete && !r.data.dismissed && (window.location.hash || "#/") === "#/") {
        window.location.hash = "#/demarrage";
      }
    });
  }, []);
  async function logout() {
    await api("POST", "/api/auth/logout");
    onChange();
  }
  return (
    <div className="shell">
      <header className="topbar">
        <strong>mail-sorter</strong>
        {!status.desktop && (
          <button type="button" className="link" onClick={logout}>
            Se déconnecter
          </button>
        )}
      </header>
      <div className="layout">
        <nav className="sidebar" aria-label="Navigation principale">
          {onboarding && !onboarding.complete && (
            <a href="#/demarrage" aria-current={hash === "#/demarrage" ? "page" : undefined}>
              Premiers pas
            </a>
          )}
          {SCREENS.map((s) => (
            <a key={s.hash} href={s.hash} aria-current={hash === s.hash ? "page" : undefined}>
              {s.label}
              {s.hash === "#/surveillance" && alerts.length > 0 && (
                <span
                  className="badge"
                  role="img"
                  aria-label={`${alerts.length} alerte${alerts.length > 1 ? "s" : ""}`}
                >
                  {alerts.length}
                </span>
              )}
            </a>
          ))}
        </nav>
        <main className="content">
          {status.desktop && <AutostartProposal refreshKey={hash} />}
          <UpdateBanner desktop={Boolean(status.desktop)} />
          {alerts.length > 0 && hash !== "#/surveillance" && (
            <div
              className={`banner ${alerts.some((a) => a.severity === "error") ? "error" : ""}`}
              role="alert"
            >
              {alerts[0]?.message}
              {alerts.length > 1 && ` (et ${alerts.length - 1} autre${alerts.length > 2 ? "s" : ""})`}{" "}
              <a href="#/surveillance">Voir</a>
            </div>
          )}
          {hash === "#/demarrage" ? (
            <OnboardingScreen onChange={loadOnboarding} />
          ) : hash === "#/surveillance" ? (
            <SurveillanceScreen />
          ) : hash === "#/journal" ? (
            <JournalScreen />
          ) : hash === "#/profils" ? (
            <Profiles />
          ) : hash === "#/fournisseurs" ? (
            <Providers />
          ) : hash === "#/boites" ? (
            <Mailboxes />
          ) : hash === "#/banc" ? (
            <BenchScreen />
          ) : hash === "#/reglages" ? (
            <SettingsScreen totp={status.totpEnabled} desktop={status.desktop} onRestored={onChange} />
          ) : hash === "#/securite" ? (
            <Security status={status} onChange={onChange} />
          ) : (
            <DashboardScreen />
          )}
        </main>
      </div>
    </div>
  );
}

function Security({ status, onChange }: { status: AuthStatus; onChange: () => void }) {
  const [pending, setPending] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [message, setMessage] = useState("");
  const [trustProxy, setTrustProxy] = useState(false);
  useEffect(() => {
    void api<{ trustProxy: boolean }>("GET", "/api/settings/security").then((r) =>
      setTrustProxy(r.data.trustProxy),
    );
  }, []);

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await api<ErrorBody>("POST", "/api/auth/totp/enable", {
      code: new FormData(e.currentTarget).get("code"),
    });
    if (r.status === 200) {
      setPending(null);
      setMessage("Double authentification activée.");
      onChange();
    } else setMessage(r.data?.error ?? "Code invalide.");
  }
  async function disable(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = await api<ErrorBody>("DELETE", "/api/auth/totp", {
      password: new FormData(e.currentTarget).get("password"),
    });
    setMessage(r.status === 204 ? "Double authentification désactivée." : (r.data?.error ?? "Erreur."));
    onChange();
  }
  async function toggleProxy(next: boolean) {
    const r = await api<{ trustProxy: boolean }>("PUT", "/api/settings/security", { trustProxy: next });
    setTrustProxy(r.data.trustProxy);
  }

  return (
    <section className="card wide">
      <h1>Sécurité</h1>
      {status.desktop ? (
        <p className="muted">
          Dans l'application installée, l'accès est protégé par votre session du système : pas de compte ni de
          double authentification. La clé maîtresse est rangée dans le trousseau du système.
        </p>
      ) : (
        <SecurityAccount
          status={status}
          pending={pending}
          setPending={setPending}
          confirm={confirm}
          disable={disable}
        />
      )}
      {!status.desktop && <ProxySetting trustProxy={trustProxy} toggleProxy={toggleProxy} />}
      <RotateKey totp={status.totpEnabled} desktop={status.desktop} />
      {message && <p role="status">{message}</p>}
    </section>
  );
}

type Pending = { secret: string; otpauthUrl: string } | null;
function SecurityAccount({
  status,
  pending,
  setPending,
  confirm,
  disable,
}: {
  status: AuthStatus;
  pending: Pending;
  setPending: (p: Pending) => void;
  confirm: (e: FormEvent<HTMLFormElement>) => void;
  disable: (e: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <>
      <h3>Double authentification (TOTP)</h3>
      {status.totpEnabled ? (
        <form onSubmit={disable} className="row">
          <span>Activée.</span>
          <input
            name="password"
            type="password"
            placeholder="Mot de passe"
            aria-label="Mot de passe"
            required
          />
          <button type="submit">Désactiver</button>
        </form>
      ) : pending ? (
        <form onSubmit={confirm}>
          <p>
            Ajoutez ce secret dans votre application d'authentification :{" "}
            <code data-testid="totp-secret">{pending.secret}</code>
          </p>
          <p className="muted small">{pending.otpauthUrl}</p>
          <div className="row">
            <input
              name="code"
              inputMode="numeric"
              pattern="\d{6}"
              placeholder="Code à 6 chiffres"
              aria-label="Code"
              required
            />
            <button type="submit">Confirmer</button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={async () => setPending((await api<typeof pending>("POST", "/api/auth/totp/setup")).data)}
        >
          Activer la double authentification
        </button>
      )}
    </>
  );
}

function ProxySetting({
  trustProxy,
  toggleProxy,
}: {
  trustProxy: boolean;
  toggleProxy: (v: boolean) => Promise<void>;
}) {
  return (
    <>
      <h3>Reverse proxy</h3>
      <label className="check">
        <input type="checkbox" checked={trustProxy} onChange={(e) => void toggleProxy(e.target.checked)} />
        Faire confiance aux en-têtes X-Forwarded-* (mail-sorter est derrière un reverse proxy HTTPS)
      </label>
    </>
  );
}
