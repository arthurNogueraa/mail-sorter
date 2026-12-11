import { expect, test } from "bun:test";
import { modelLabel } from "../src/model-label";

test("nom lisible, qualité et recommandation ; l'identifiant seul à défaut", () => {
  expect(modelLabel({ id: "liquid/d1.2", name: "d1.2", qualityIndex: 81, recommended: true })).toBe(
    "d1.2 · qualité 81/100 · recommandé",
  );
  expect(modelLabel({ id: "typesafe/jev-1.14", name: "Jev 1.14", qualityIndex: null })).toBe("Jev 1.14");
  expect(modelLabel({ id: "openai/gpt-4.1-mini" })).toBe("openai/gpt-4.1-mini");
});
