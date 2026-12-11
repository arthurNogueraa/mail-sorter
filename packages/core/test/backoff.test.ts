import { expect, test } from "bun:test";
import { backoffDelayMs, MAX_TRANSIENT_FAILURES } from "../src/backoff";

test("attente exponentielle de 30 s à 15 min", () => {
  expect([1, 2, 3, 4, 5, 6, 7].map((n) => backoffDelayMs(n) / 1000)).toEqual([
    30, 60, 120, 240, 480, 900, 900,
  ]);
});

test("Retry-After plus long est respecté, jamais au-delà de 15 min", () => {
  expect(backoffDelayMs(1, 120_000)).toBe(120_000);
  expect(backoffDelayMs(1, 10_000)).toBe(30_000);
  expect(backoffDelayMs(1, 3_600_000)).toBe(900_000);
});

test("pause après 5 échecs passagers consécutifs", () => {
  expect(MAX_TRANSIENT_FAILURES).toBe(5);
});
