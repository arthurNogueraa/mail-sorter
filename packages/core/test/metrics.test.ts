import { describe, expect, test } from "bun:test";
import {
  categoryScores,
  exactMatch,
  hierarchicalScore,
  holm,
  mcnemarMidP,
  microMacroF1,
  pairedBootstrap,
  verdict,
  wilson,
} from "../src/metrics";

describe("intervalle de Wilson", () => {
  test("80 % sur 100 emails : 71 % – 87 % (table de référence)", () => {
    const { low, high } = wilson(80, 100);
    expect(low).toBeCloseTo(0.711, 3);
    expect(high).toBeCloseTo(0.867, 3);
  });
  test("cas limites : 0/0, 0/n et n/n restent dans [0 ; 1]", () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
    expect(wilson(0, 30).low).toBe(0);
    expect(wilson(30, 30).high).toBeCloseTo(1, 10);
  });
});

describe("McNemar mid-p (valeurs de la note de recherche)", () => {
  test.each([
    [5, 0, 0.031],
    [8, 2, 0.065],
    [10, 3, 0.057],
    [9, 1, 0.012],
    [15, 5, 0.027],
    [20, 10, 0.071],
  ])("%p / %p → %p", (a, b, p) => {
    expect(mcnemarMidP(a, b)).toBeCloseTo(p, 3);
    expect(mcnemarMidP(b, a)).toBeCloseTo(p, 3);
  });
  test("aucun désaccord : p = 1", () => expect(mcnemarMidP(0, 0)).toBe(1));
});

test("correction de Holm", () => {
  expect(holm([0.01, 0.04, 0.03])).toEqual([0.03, 0.06, 0.06]);
  expect(holm([0.5, 0.9])).toEqual([1, 1]);
});

describe("métriques multi-étiquettes", () => {
  const gold = [["a"], ["a", "b"], [], ["c"]];
  const pred = [["a"], ["a"], [], ["b"]];
  test("exact match", () => expect(exactMatch(pred, gold)).toEqual([1, 0, 1, 0]));
  test("micro et macro-F1", () => {
    // a : TP 2 ; b : FN 1, FP 1 ; c : FN 1. Micro : TP 2, FP 1, FN 2 → P 2/3, R 1/2, F1 4/7.
    const { micro, macro } = microMacroF1(pred, gold, ["a", "b", "c"]);
    expect(micro).toBeCloseTo(4 / 7, 10);
    // F1 par Catégorie : a = 1, b = 0, c = 0 → macro = 1/3.
    expect(macro).toBeCloseTo(1 / 3, 10);
  });
  test("scores par Catégorie avec support", () => {
    expect(categoryScores(pred, gold, ["a", "b"])).toEqual([
      { id: "a", precision: 1, recall: 1, f1: 1, support: 2 },
      { id: "b", precision: 0, recall: 0, f1: 0, support: 1 },
    ]);
  });
  test("score hiérarchique : ½ point quand seul le parent est trouvé", () => {
    const parentOf = (id: string) => (id === "pro_factures" ? "pro" : null);
    expect(hierarchicalScore([["pro"]], [["pro_factures"]], parentOf)).toEqual([0.5]);
    expect(hierarchicalScore([["pro_factures"]], [["pro_factures"]], parentOf)).toEqual([1]);
    expect(hierarchicalScore([["autre"]], [["pro_factures"]], parentOf)).toEqual([0]);
    expect(hierarchicalScore([[]], [[]], parentOf)).toEqual([1]);
    // Une Catégorie en trop fait baisser le score.
    expect(hierarchicalScore([["pro_factures", "autre"]], [["pro_factures"]], parentOf)).toEqual([0.5]);
  });
});

test("bootstrap apparié : reproductible (graine fixe), intervalle autour de l'écart observé", () => {
  const a = Array.from({ length: 200 }, (_, i) => (i % 10 < 9 ? 1 : 0));
  const b = Array.from({ length: 200 }, (_, i) => (i % 10 < 6 ? 1 : 0));
  const mean = (xs: number[], idx: number[]) => idx.reduce((s, i) => s + (xs[i] ?? 0), 0) / idx.length;
  const r1 = pairedBootstrap(200, (idx) => mean(a, idx) - mean(b, idx), { iterations: 500, seed: 7 });
  const r2 = pairedBootstrap(200, (idx) => mean(a, idx) - mean(b, idx), { iterations: 500, seed: 7 });
  expect(r1).toEqual(r2);
  expect(r1.estimate).toBeCloseTo(0.3, 10);
  expect(r1.low).toBeGreaterThan(0.2);
  expect(r1.high).toBeLessThan(0.4);
});

describe("verdict", () => {
  const scores = (n: number, correct: number) => Array.from({ length: n }, (_, i) => (i < correct ? 1 : 0));
  test("aucun verdict sous 50 emails", () => {
    const v = verdict([
      { name: "A", correct: scores(40, 38) },
      { name: "B", correct: scores(40, 10) },
    ]);
    expect(v).toMatchObject({ kind: "too-small", text: expect.stringContaining("50 emails") });
  });
  test("gagnant net, avec avertissement sous 100 emails", () => {
    const v = verdict([
      { name: "A", correct: scores(80, 76) },
      { name: "B", correct: scores(80, 40) },
    ]);
    expect(v.kind).toBe("winner");
    expect(v.text).toContain("« A » range le mieux");
    expect(v.warning).toContain("100");
  });
  test("écart trop faible : pas de différence démontrée", () => {
    const a = scores(120, 100);
    const b = [...scores(120, 100)];
    b[0] = 0;
    b[110] = 1;
    b[111] = 1;
    const v = verdict([
      { name: "A", correct: a },
      { name: "B", correct: b },
    ]);
    expect(v.kind).toBe("no-difference");
    expect(v.text).toContain("Pas de différence démontrée");
    expect(v.warning).toBeUndefined();
  });
});
