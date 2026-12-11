import { expect, test } from "bun:test";
import { defaultLimitsFor, RateLimiter } from "../src/providers/rate-limiter";

test("limites par défaut : 60/min et 4 simultanés ; 1 simultané pour un modèle local", () => {
  expect(defaultLimitsFor("https://openrouter.ai/api/v1")).toEqual({ perMinute: 60, concurrency: 4 });
  expect(defaultLimitsFor(null)).toEqual({ perMinute: 60, concurrency: 4 });
  for (const local of [
    "http://localhost:11434/v1",
    "http://127.0.0.1:1234/v1",
    "http://192.168.1.20:11434/v1",
    "http://ollama:11434/v1",
  ]) {
    expect(defaultLimitsFor(local).concurrency).toBe(1);
  }
});

test("au plus N appels simultanés ; les suivants attendent qu'une place se libère", async () => {
  const limiter = new RateLimiter({ perMinute: 1000, concurrency: 2 });
  let running = 0;
  let peak = 0;
  const task = async () => {
    running++;
    peak = Math.max(peak, running);
    await Bun.sleep(20);
    running--;
  };
  await Promise.all(Array.from({ length: 6 }, () => limiter.run(task)));
  expect(peak).toBe(2);
});

test("au plus N requêtes par minute (horloge simulée)", async () => {
  let clock = 0;
  const waits: number[] = [];
  const limiter = new RateLimiter(
    { perMinute: 2, concurrency: 10 },
    {
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    },
  );
  for (let i = 0; i < 4; i++) await limiter.run(async () => {});
  // 2 appels immédiats, puis il faut attendre que la fenêtre d'une minute libère de la place.
  expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60_000);
});
