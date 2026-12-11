import { expect, test } from "bun:test";
import { budgetState, callCost, monthStart } from "../src/cost";

test("coût d'un appel : celui annoncé par le Fournisseur (OpenRouter) en priorité", () => {
  expect(
    callCost(
      { inputTokens: 1000, outputTokens: 10, reportedCost: 0.0021 },
      { inputPerMillion: 99, outputPerMillion: 99 },
    ),
  ).toBe(0.0021);
});

test("sinon jetons × table de prix (par million de jetons)", () => {
  expect(
    callCost({ inputTokens: 2000, outputTokens: 500 }, { inputPerMillion: 0.4, outputPerMillion: 1.6 }),
  ).toBeCloseTo(0.0016, 10);
});

test("coût inconnu sans prix ni coût annoncé", () => {
  expect(callCost({ inputTokens: 2000, outputTokens: 500 }, null)).toBeNull();
});

test("budget : alerte à 80 %, dépassé à 100 %, rien sans budget", () => {
  expect(budgetState(7.9, 10)).toBe("ok");
  expect(budgetState(8, 10)).toBe("warning");
  expect(budgetState(10, 10)).toBe("exceeded");
  expect(budgetState(1000, null)).toBe("ok");
});

test("début du mois dans le fuseau réglé", () => {
  // 1er décembre 00 h 30 à Paris = 30 novembre 23 h 30 UTC : on est déjà en décembre.
  expect(monthStart(new Date("2026-11-30T23:30:00Z"), "Europe/Paris").toISOString()).toBe(
    "2026-11-30T23:00:00.000Z",
  );
  expect(monthStart(new Date("2026-12-11T10:00:00Z"), "Europe/Paris").toISOString()).toBe(
    "2026-11-30T23:00:00.000Z",
  );
  expect(monthStart(new Date("2026-12-11T10:00:00Z"), "UTC").toISOString()).toBe("2026-12-01T00:00:00.000Z");
});
