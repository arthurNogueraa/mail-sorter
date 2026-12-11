import type { Database } from "bun:sqlite";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { SecretVault } from "../secrets/secret-vault";
import { newTotpSecret, otpauthUrl, verifyTotp } from "./totp";

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
export const MIN_PASSWORD_LENGTH = 12;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Émet un code de configuration à usage unique tant qu'aucun compte admin n'existe
 * (à afficher dans les logs). Renvoie null si le compte existe déjà.
 */
export function issueSetupCode(db: Database): string | null {
  if (db.query("SELECT 1 FROM admin").get()) return null;
  const group = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  const code = `${group()}-${group()}-${group()}`;
  db.run("INSERT OR REPLACE INTO _app_meta (key, value) VALUES ('setup_code_hash', ?)", [sha256(code)]);
  return code;
}

/** Mot de passe oublié : supprime le compte admin, ses sessions et sa 2FA, puis émet un nouveau code. */
export function resetAdmin(db: Database, vault: SecretVault): string {
  db.transaction(() => {
    db.run("DELETE FROM admin");
    db.run("DELETE FROM sessions");
    vault.remove("admin:totp");
    vault.remove("admin:totp:pending");
  })();
  const code = issueSetupCode(db);
  if (!code) throw new Error("réinitialisation du compte admin impossible");
  return code;
}

export type SetupResult =
  | { ok: true; token: string }
  | { ok: false; reason: "already-done" | "bad-code" | "weak-password" };

export type LoginResult = { ok: true; token: string } | { ok: false; totpRequired: boolean };
const TOTP_REF = "admin:totp";
const TOTP_PENDING_REF = "admin:totp:pending";

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly vault: SecretVault,
    private readonly now: () => number = Date.now,
  ) {}

  totpEnabled(): boolean {
    return Boolean(
      this.db.query<{ t: number }, []>("SELECT totp_enabled AS t FROM admin WHERE id = 1").get()?.t,
    );
  }

  /**
   * Ré-authentification pour les opérations sensibles (sauvegarde, restauration, rotation de clé) :
   * mot de passe admin, et code TOTP si la double authentification est active.
   */
  async verifyAdmin(password: string, totpCode?: string): Promise<boolean> {
    if (!(await this.passwordOk(password))) return false;
    if (!this.totpEnabled()) return true;
    const secret = this.vault.describe(TOTP_REF).status === "ok" ? this.vault.reveal(TOTP_REF) : null;
    return Boolean(secret && totpCode && verifyTotp(secret, totpCode, this.now()));
  }

  private async passwordOk(password: string): Promise<boolean> {
    const row = this.db
      .query<{ password_hash: string }, []>("SELECT password_hash FROM admin WHERE id = 1")
      .get();
    return Boolean(row && (await Bun.password.verify(password, row.password_hash)));
  }

  /** Prépare un secret TOTP, actif seulement après confirmation d'un code. */
  startTotpSetup(): { secret: string; otpauthUrl: string } {
    const secret = newTotpSecret();
    this.vault.put(TOTP_PENDING_REF, secret, "password");
    return { secret, otpauthUrl: otpauthUrl(secret, "admin") };
  }

  confirmTotp(code: string): boolean {
    const pending =
      this.vault.describe(TOTP_PENDING_REF).status === "ok" ? this.vault.reveal(TOTP_PENDING_REF) : null;
    if (!pending || !verifyTotp(pending, code, this.now())) return false;
    this.db.transaction(() => {
      this.vault.put(TOTP_REF, pending, "password");
      this.vault.remove(TOTP_PENDING_REF);
      this.db.run("UPDATE admin SET totp_enabled = 1 WHERE id = 1");
    })();
    return true;
  }

  async disableTotp(password: string): Promise<boolean> {
    if (!(await this.passwordOk(password))) return false;
    this.db.transaction(() => {
      this.db.run("UPDATE admin SET totp_enabled = 0 WHERE id = 1");
      this.vault.remove(TOTP_REF);
    })();
    return true;
  }

  hasAdmin(): boolean {
    return this.db.query("SELECT 1 FROM admin").get() !== null;
  }

  /** Code de configuration valide (installation sans compte admin). */
  setupCodeOk(code: string): boolean {
    const stored = this.db
      .query<{ value: string }, []>("SELECT value FROM _app_meta WHERE key = 'setup_code_hash'")
      .get()?.value;
    const given = sha256(code.trim().toUpperCase());
    return Boolean(stored && timingSafeEqual(Buffer.from(stored), Buffer.from(given)));
  }

  /** Après une restauration : le compte admin vient de la sauvegarde, le code de configuration ne sert plus. */
  forgetSetupCode(): void {
    this.db.run("DELETE FROM _app_meta WHERE key = 'setup_code_hash'");
  }

  async setup(code: string, password: string): Promise<SetupResult> {
    if (this.hasAdmin()) return { ok: false, reason: "already-done" };
    if (!this.setupCodeOk(code)) return { ok: false, reason: "bad-code" };
    if (password.length < MIN_PASSWORD_LENGTH) return { ok: false, reason: "weak-password" };
    const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
    this.db.transaction(() => {
      this.db.run("INSERT INTO admin (id, password_hash, created_at) VALUES (1, ?, ?)", [
        hash,
        new Date(this.now()).toISOString(),
      ]);
      this.db.run("DELETE FROM _app_meta WHERE key = 'setup_code_hash'");
    })();
    return { ok: true, token: this.openSession() };
  }

  /** Vérifie le mot de passe admin (et le code TOTP s'il est activé) ; ouvre une session si tout est correct. */
  async login(password: string, totp?: string): Promise<LoginResult> {
    if (!(await this.passwordOk(password))) return { ok: false, totpRequired: false };
    if (this.totpEnabled()) {
      const secret = this.vault.reveal(TOTP_REF);
      if (!totp || !verifyTotp(secret, totp, this.now())) return { ok: false, totpRequired: true };
    }
    return { ok: true, token: this.openSession() };
  }

  closeSession(token: string | undefined): void {
    if (token) this.db.run("DELETE FROM sessions WHERE token_hash = ?", [sha256(token)]);
  }

  private openSession(): string {
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    this.db.run("INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)", [
      sha256(token),
      now,
      now + SESSION_TTL_MS,
    ]);
    return token;
  }

  /** Vérifie une session et prolonge son échéance (30 jours glissants). */
  touchSession(token: string | undefined): boolean {
    if (!token) return false;
    const now = this.now();
    const hash = sha256(token);
    const row = this.db
      .query<{ expires_at: number }, [string]>("SELECT expires_at FROM sessions WHERE token_hash = ?")
      .get(hash);
    if (!row || row.expires_at <= now) return false;
    this.db.run("UPDATE sessions SET expires_at = ? WHERE token_hash = ?", [now + SESSION_TTL_MS, hash]);
    return true;
  }
}
