/** Limite les échecs d'authentification par client : au-delà de `max` échecs dans la fenêtre, blocage. */
export class AttemptLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly now: () => number,
    private readonly max = 5,
    private readonly windowMs = 15 * 60 * 1000,
  ) {}

  private recent(client: string): number[] {
    const since = this.now() - this.windowMs;
    const kept = (this.failures.get(client) ?? []).filter((t) => t > since);
    this.failures.set(client, kept);
    return kept;
  }

  /** Secondes à attendre si le client est bloqué, sinon 0. */
  blockedFor(client: string): number {
    const recent = this.recent(client);
    if (recent.length < this.max) return 0;
    const oldest = recent[recent.length - this.max] ?? this.now();
    return Math.max(1, Math.ceil((oldest + this.windowMs - this.now()) / 1000));
  }

  fail(client: string): void {
    this.recent(client).push(this.now());
  }

  succeed(client: string): void {
    this.failures.delete(client);
  }
}
