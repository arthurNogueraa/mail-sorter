import { expect, test } from "bun:test";
import { buildDecisionsQuery, explainScores, scoresFromAnswers } from "../src/decisions-query";
import { DEFAULT_INPUT_SETTINGS } from "../src/email-input";
import { DEFAULT_STRATEGY, type ProfileContent } from "../src/profile";

const profile: ProfileContent = {
  providerId: 1,
  model: "typesafe/jev-1.14",
  fallback: null,
  temperature: null,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "Les emails EDF sont des factures.",
  masking: false,
  threshold: 0.6,
  strategy: DEFAULT_STRATEGY,
  categories: [
    { id: "pro", name: "Pro", description: "Travail.", parentId: null },
    { id: "pro_factures", name: "Factures", description: "Factures et devis.", parentId: "pro" },
  ],
  pinnedExamples: [
    {
      email: { from: "a@b.fr", subject: "Devis", date: "2026-12-01", text: "Ci-joint." },
      labels: ["pro_factures"],
    },
  ],
};

test("une question oui/non par Catégorie, clés courtes et sûres, chemin et description dans la consigne", () => {
  const q = buildDecisionsQuery(profile, "Sujet : Facture EDF");
  expect(Object.keys(q.questions)).toEqual(["c1", "c2"]);
  expect(q.keys).toEqual({ c1: "pro", c2: "pro_factures" });
  expect(q.questions.c2).toMatchObject({ type: "noul" });
  expect(q.questions.c2?.instructions).toContain("Pro > Factures");
  expect(q.questions.c2?.instructions).toContain("Factures et devis.");
  expect(q.state).toMatchObject({
    email: "Sujet : Facture EDF",
    consignes: "Les emails EDF sont des factures.",
  });
  expect(JSON.stringify(q.state)).toContain("Devis");
});

test("les probabilités « oui » deviennent les scores des Catégories ; une question refusée vaut 0", () => {
  const { keys } = buildDecisionsQuery(profile, "x");
  expect(scoresFromAnswers(keys, { c1: { noul: 0.7 }, c2: { refusal: "non" } })).toEqual({
    pro: 0.7,
    pro_factures: 0,
  });
});

test("explication en clair à partir des scores", () => {
  expect(explainScores(profile, { pro: 0.7, pro_factures: 0.95 }, ["pro_factures"])).toBe(
    "Pro > Factures à 95 % (seuil 60 %).",
  );
  expect(explainScores(profile, { pro: 0.45, pro_factures: 0.3 }, [])).toBe(
    "Aucune Catégorie n'atteint son seuil ; la plus proche : Pro à 45 % (seuil 60 %).",
  );
});
