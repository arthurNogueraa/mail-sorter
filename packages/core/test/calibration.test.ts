import { expect, test } from "bun:test";
import { calibrationTable, majority, stability } from "../src/calibration";

// 4 emails : scores de « f » et étiquettes attendues.
const scores = [{ f: 0.95 }, { f: 0.8 }, { f: 0.5 }, { f: 0.2 }];
const gold = [["f"], ["f"], [], ["f"]];

test("précision et rappel par seuil, support et nombre de prédictions", () => {
  const t = calibrationTable(scores, gold, "f", [0.3, 0.6, 0.9]);
  expect(t.rows).toEqual([
    { threshold: 0.3, precision: 2 / 3, recall: 2 / 3, predicted: 3 },
    { threshold: 0.6, precision: 1, recall: 2 / 3, predicted: 2 },
    { threshold: 0.9, precision: 1, recall: 1 / 3, predicted: 1 },
  ]);
  expect(t.support).toBe(3);
});

test("seuil proposé : le plus petit qui donne une précision ≥ 90 %", () => {
  expect(calibrationTable(scores, gold, "f", [0.3, 0.6, 0.9]).proposed).toBe(0.6);
  // Aucun seuil n'atteint 90 % : pas de proposition.
  expect(calibrationTable([{ f: 0.9 }, { f: 0.9 }], [[], ["f"]], "f", [0.5]).proposed).toBeNull();
  // Grille par défaut : de 0,05 à 0,95 par pas de 0,05.
  expect(calibrationTable(scores, gold, "f").rows).toHaveLength(19);
});

test("passes multiples : vote majoritaire et stabilité", () => {
  expect(majority([1, 0, 1])).toBe(1);
  expect(majority([1, 0, 0])).toBe(0);
  expect(
    stability([
      ["a", "a", "a"],
      ["a", "b", "a"],
    ]),
  ).toBe(0.5);
});
