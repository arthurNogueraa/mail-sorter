import { expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY, type ProfileContent } from "@mail-sorter/core";
import { diffProfiles } from "../src/profile-diff";

const base: ProfileContent = {
  providerId: 1,
  model: "gpt-4.1-mini",
  fallback: null,
  temperature: 0,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "",
  masking: false,
  threshold: 0.6,
  strategy: DEFAULT_STRATEGY,
  categories: [
    { id: "pro", name: "Pro", description: "Travail.", parentId: null },
    { id: "perso", name: "Perso", description: "", parentId: null },
  ],
};

test("liste les changements lisibles entre deux Versions", () => {
  const next: ProfileContent = {
    ...base,
    model: "claude-haiku-5-5",
    threshold: 0.75,
    instructions: "Sois strict.",
    masking: true,
    input: { ...DEFAULT_INPUT_SETTINGS, attachments: true },
    categories: [
      { id: "perso", name: "Personnel", description: "", parentId: null },
      { id: "pro", name: "Pro", description: "Travail.", parentId: null },
      { id: "newsletters", name: "Newsletters", description: "", parentId: null },
    ],
  };
  expect(diffProfiles(base, next)).toEqual([
    "Modèle : gpt-4.1-mini → claude-haiku-5-5",
    "Seuil global : 0.6 → 0.75",
    "Masquage : désactivé → activé",
    "Entrée : pièces jointes ajoutées",
    "Consignes modifiées",
    "Catégorie ajoutée : Newsletters",
    "Catégorie renommée : Perso → Personnel",
    "Ordre des Catégories modifié",
  ]);
});

test("deux Versions identiques : aucun changement", () => {
  expect(diffProfiles(base, base)).toEqual([]);
});
