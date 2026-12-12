// Accès MCP : activation, jetons (affichés une seule fois, seule l'empreinte est gardée) et journal des
// actions faites par ce canal.
import type { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import type { Settings } from "../settings";

export type McpTokenView = {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
};
export type McpEvent = {
  id: number;
  token: string | null;
  tool: string;
  ok: boolean;
  detail: string | null;
  at: string;
};

const ENABLED = "mcp.enabled";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export class McpService {
  constructor(
    private readonly db: Database,
    private readonly settings: Settings,
    private readonly now: () => number = Date.now,
  ) {}

  private iso() {
    return new Date(this.now()).toISOString();
  }

  enabled(): boolean {
    return this.settings.get<boolean>(ENABLED, false);
  }

  setEnabled(on: boolean): void {
    this.settings.set(ENABLED, on);
  }

  /** Crée un jeton ; la valeur n'est renvoyée qu'ici. */
  createToken(name: string): { token: string; view: McpTokenView } {
    const token = `msk_${randomBytes(24).toString("hex")}`;
    const row = this.db
      .query<{ id: number }, [string, string, string]>(
        "INSERT INTO mcp_tokens (name, token_hash, created_at) VALUES (?, ?, ?) RETURNING id",
      )
      .get(name, hash(token), this.iso());
    const view = this.tokens().find((t) => t.id === row?.id);
    if (!view) throw new Error("création du jeton impossible");
    return { token, view };
  }

  tokens(): McpTokenView[] {
    return this.db
      .query<
        {
          id: number;
          name: string;
          created_at: string;
          last_used_at: string | null;
          revoked_at: string | null;
        },
        []
      >("SELECT id, name, created_at, last_used_at, revoked_at FROM mcp_tokens ORDER BY id DESC")
      .all()
      .map((r) => ({
        id: r.id,
        name: r.name,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
        revoked: r.revoked_at !== null,
      }));
  }

  revoke(id: number): boolean {
    return (
      this.db.run("UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [
        this.iso(),
        id,
      ]).changes > 0
    );
  }

  /** Jeton valide (non révoqué) ; null sinon. Note la dernière utilisation. */
  verify(bearer: string | undefined): { id: number; name: string } | null {
    if (!bearer?.startsWith("msk_")) return null;
    const row = this.db
      .query<{ id: number; name: string }, [string]>(
        "SELECT id, name FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL",
      )
      .get(hash(bearer));
    if (row) this.db.run("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?", [this.iso(), row.id]);
    return row ?? null;
  }

  log(tokenId: number, tool: string, ok: boolean, detail: string): void {
    this.db.run("INSERT INTO mcp_events (token_id, tool, ok, detail, created_at) VALUES (?, ?, ?, ?, ?)", [
      tokenId,
      tool,
      ok ? 1 : 0,
      detail.slice(0, 300),
      this.iso(),
    ]);
  }

  events(limit = 50): McpEvent[] {
    return this.db
      .query<
        {
          id: number;
          name: string | null;
          tool: string;
          ok: number;
          detail: string | null;
          created_at: string;
        },
        [number]
      >(
        `SELECT e.id, t.name, e.tool, e.ok, e.detail, e.created_at FROM mcp_events e
         LEFT JOIN mcp_tokens t ON t.id = e.token_id ORDER BY e.id DESC LIMIT ?`,
      )
      .all(limit)
      .map((r) => ({
        id: r.id,
        token: r.name,
        tool: r.tool,
        ok: Boolean(r.ok),
        detail: r.detail,
        at: r.created_at,
      }));
  }
}
