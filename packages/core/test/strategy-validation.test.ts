import { describe, expect, test } from "bun:test";
import { DEFAULT_STRATEGY, parseProfileContent, validateProfile } from "../src/profile";
import { PROFILE } from "./fixtures";

describe("validation de la Stratégie de rangement", () => {
  test.each([
    [
      "variable inconnue dans un gabarit de Catégorie",
      {
        categories: [
          {
            id: "a",
            name: "A",
            description: "",
            parentId: null,
            target: { kind: "template", template: "A/{auteur}" },
          },
        ],
      },
      "{auteur}",
    ],
    [
      "gabarit vide",
      {
        categories: [
          {
            id: "a",
            name: "A",
            description: "",
            parentId: null,
            target: { kind: "template", template: "  " },
          },
        ],
      },
      "vide",
    ],
    [
      "variable inconnue dans le gabarit par défaut",
      { strategy: { ...DEFAULT_STRATEGY, defaultTemplate: "{categorie}/{jour}" } },
      "{jour}",
    ],
    [
      "variable inconnue dans le dossier de repli",
      { strategy: { ...DEFAULT_STRATEGY, fallbackFolder: "À trier/{x}" } },
      "{x}",
    ],
  ])("refuse : %s", (_label, override, needle) => {
    const errors = validateProfile({ ...PROFILE, ...override } as typeof PROFILE);
    expect(errors.join(" ")).toContain(needle);
  });

  test("accepte toutes les variables documentées", () => {
    const ok = {
      ...PROFILE,
      strategy: { ...DEFAULT_STRATEGY, defaultTemplate: "{categorie}/{domaine}/{expediteur}/{annee}/{mois}" },
    };
    expect(validateProfile(ok)).toEqual([]);
  });

  test("un Profil enregistré sans Stratégie reçoit la Stratégie par défaut", () => {
    const { strategy: _s, ...legacy } = PROFILE;
    const parsed = parseProfileContent(legacy);
    expect(parsed.ok && parsed.content.strategy).toEqual(DEFAULT_STRATEGY);
  });

  test("la cible « rester en place » et les gabarits propres passent le contrôle de forme", () => {
    const parsed = parseProfileContent({
      ...PROFILE,
      categories: [
        { id: "a", name: "A", description: "", parentId: null, target: { kind: "stay" } },
        {
          id: "b",
          name: "B",
          description: "",
          parentId: null,
          target: { kind: "template", template: "B/{domaine}" },
        },
      ],
    });
    expect(parsed.ok).toBe(true);
  });
});
