import { describe, expect, test } from "bun:test";
import { buildDecisionRequest } from "../src/decision-request";
import { validateProfile } from "../src/profile";
import { PROFILE } from "./fixtures";

describe("construction de la requête de décision", () => {
  test("le prompt système décrit l'arbre (chemins, descriptions), les règles et les consignes libres", () => {
    const req = buildDecisionRequest(PROFILE, "Sujet : Votre facture");
    expect(req.system).toContain("Pro > Factures");
    expect(req.system).toContain("Factures et relevés à payer ou archiver.");
    expect(req.system).toContain("Les emails de l'URSSAF vont toujours dans Pro.");
    expect(req.system).toMatch(/plus précise/i);
    expect(req.user).toContain("Sujet : Votre facture");
  });

  test("schéma aplati : un score requis par Catégorie, une justification, rien d'autre", () => {
    const { schema } = buildDecisionRequest(PROFILE, "x");
    expect(schema.required).toEqual(["scores", "justification"]);
    expect(schema.additionalProperties).toBe(false);
    const scores = schema.properties.scores;
    expect(scores.required).toEqual(["important", "pro", "pro_factures", "pro_clients", "newsletters"]);
    expect(scores.additionalProperties).toBe(false);
    expect(scores.properties.pro_factures).toEqual({
      type: "number",
      description: "Pro > Factures : Factures et relevés à payer ou archiver.",
    });
  });

  test("le masquage s'applique à l'email quand le Profil l'active", () => {
    const req = buildDecisionRequest({ ...PROFILE, masking: true }, "De : paul.martin@acme.io");
    expect(req.user).not.toContain("paul.martin");
    expect(req.user).toContain("@acme.io");
  });
});

describe("validation d'un Profil", () => {
  test.each([
    [
      "identifiant invalide",
      { categories: [{ id: "Pro Factures", name: "x", description: "", parentId: null }] },
    ],
    ["identifiant en double", { categories: [PROFILE.categories[0], PROFILE.categories[0]] }],
    ["parent inconnu", { categories: [{ id: "a", name: "A", description: "", parentId: "zzz" }] }],
    ["seuil hors 0–1", { threshold: 1.5 }],
    ["aucune Catégorie", { categories: [] }],
  ])("refuse : %s", (_label, override) => {
    expect(validateProfile({ ...PROFILE, ...override } as typeof PROFILE)).not.toEqual([]);
  });

  test("accepte le Profil de démonstration", () => {
    expect(validateProfile(PROFILE)).toEqual([]);
  });
});

describe("Exemples épinglés", () => {
  const withExamples = (masking: boolean) =>
    buildDecisionRequest(
      {
        ...PROFILE,
        masking,
        pinnedExamples: [
          {
            sourceId: 12,
            email: {
              from: "EDF <factures@edf.fr>",
              subject: "Votre facture",
              date: "2026-11-02",
              text: "Montant : 42 €. Contact 06 12 34 56 78",
            },
            labels: [PROFILE.categories[0]?.id ?? ""],
          },
        ],
      },
      "email",
    );

  test("montrés au modèle dans le message système, avec les Catégories attendues", () => {
    const r = withExamples(false);
    expect(r.system).toContain("Exemples déjà classés");
    expect(r.system).toContain("Sujet : Votre facture");
    expect(r.system).toContain(`Catégories attendues : ${PROFILE.categories[0]?.id}`);
  });

  test("masqués comme l'email quand le Profil active le masquage", () => {
    expect(withExamples(true).system).not.toContain("06 12 34 56 78");
    expect(withExamples(false).system).toContain("06 12 34 56 78");
  });
});
