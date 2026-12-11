import { describe, expect, test } from "bun:test";
import { interpretDecision } from "../src/decision-result";
import { PROFILE } from "./fixtures";

const scores = (s: Partial<Record<string, number>>) => ({
  scores: { important: 0, pro: 0, pro_factures: 0, pro_clients: 0, newsletters: 0, ...s },
  justification: "Facture EDF de décembre.",
});

describe("interprétation de la réponse du modèle", () => {
  test("une enfant retenue écarte son parent ; la justification est conservée", () => {
    const r = interpretDecision(PROFILE, scores({ pro: 0.7, pro_factures: 0.9 }));
    expect(r).toMatchObject({
      ok: true,
      retained: ["pro_factures"],
      justification: "Facture EDF de décembre.",
    });
  });

  test("un parent seul est retenu en repli", () => {
    expect(interpretDecision(PROFILE, scores({ pro: 0.8 }))).toMatchObject({ ok: true, retained: ["pro"] });
  });

  test("le seuil propre à une Catégorie prime sur le seuil global", () => {
    expect(interpretDecision(PROFILE, scores({ pro_clients: 0.75 }))).toMatchObject({
      ok: true,
      retained: [],
    });
    expect(interpretDecision(PROFILE, scores({ pro_clients: 0.85 }))).toMatchObject({
      ok: true,
      retained: ["pro_clients"],
    });
  });

  test("plusieurs Catégories retenues, dans l'ordre de l'arbre (la priorité)", () => {
    const r = interpretDecision(PROFILE, scores({ newsletters: 0.7, important: 0.9, pro_factures: 0.8 }));
    expect(r).toMatchObject({ ok: true, retained: ["important", "pro_factures", "newsletters"] });
  });

  test("les scores hors 0–1 sont ramenés dans les bornes", () => {
    const r = interpretDecision(PROFILE, scores({ pro_factures: 1.4, newsletters: -0.2 }));
    expect(r.ok && r.scores.pro_factures).toBe(1);
    expect(r.ok && r.scores.newsletters).toBe(0);
  });

  test.each([
    ["Catégorie manquante", { scores: { pro: 0.5 }, justification: "x" }],
    ["score non numérique", { ...scores({}), scores: { ...scores({}).scores, pro: "élevé" } }],
    ["Catégorie inconnue", { ...scores({}), scores: { ...scores({}).scores, autre: 0.5 } }],
    ["justification absente", { scores: scores({}).scores }],
    ["pas un objet", "Je pense que c'est une facture."],
  ])("refuse une réponse invalide : %s", (_label, raw) => {
    const r = interpretDecision(PROFILE, raw);
    expect(r.ok).toBe(false);
  });

  test("une petite-fille retenue écarte aussi son grand-parent", () => {
    const deep = {
      ...PROFILE,
      categories: [
        { id: "pro", name: "Pro", description: "", parentId: null },
        { id: "pro_clients", name: "Clients", description: "", parentId: "pro" },
        { id: "pro_clients_acme", name: "Acme", description: "", parentId: "pro_clients" },
      ],
    };
    const r = interpretDecision(deep, {
      scores: { pro: 0.9, pro_clients: 0.3, pro_clients_acme: 0.95 },
      justification: "Devis Acme.",
    });
    expect(r).toMatchObject({ ok: true, retained: ["pro_clients_acme"] });
  });
});
