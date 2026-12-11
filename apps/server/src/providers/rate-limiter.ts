import { isIP } from "node:net";

export type RateLimits = { perMinute: number; concurrency: number };

/** Adresse locale ou réseau privé : un modèle sur la machine (Ollama, LM Studio) ne supporte qu'un appel à la fois. */
function isLocal(baseUrl: string): boolean {
  let host: string;
  try {
    host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (host === "localhost" || host.endsWith(".local") || !host.includes(".")) return true;
  if (isIP(host) === 4) {
    const [a, b] = host.split(".").map(Number);
    return (
      a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && (b ?? 0) >= 16 && (b ?? 0) <= 31)
    );
  }
  return host === "::1";
}

export function defaultLimitsFor(baseUrl: string | null): RateLimits {
  return { perMinute: 60, concurrency: baseUrl && isLocal(baseUrl) ? 1 : 4 };
}

type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };

/** Limiteur partagé par toutes les tâches d'un Fournisseur : appels simultanés et requêtes par minute (fenêtre glissante). */
export class RateLimiter {
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly starts: number[] = [];

  constructor(
    public limits: RateLimits,
    private readonly clock: Clock = { now: Date.now, sleep: (ms) => Bun.sleep(ms) },
  ) {}

  private async acquire(): Promise<void> {
    if (this.active >= this.limits.concurrency) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    for (;;) {
      const windowStart = this.clock.now() - 60_000;
      while (this.starts.length && (this.starts[0] ?? 0) <= windowStart) this.starts.shift();
      if (this.starts.length < this.limits.perMinute) break;
      await this.clock.sleep((this.starts[0] ?? 0) - windowStart);
    }
    this.starts.push(this.clock.now());
  }

  private release(): void {
    this.active--;
    this.waiting.shift()?.();
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }
}
