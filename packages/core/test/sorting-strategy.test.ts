import { describe, expect, test } from "bun:test";
import type { EmailMessage } from "../src/email-input";
import type { ProfileContent } from "../src/profile";
import { computeAction } from "../src/sorting-strategy";
import { PROFILE } from "./fixtures";

const email = (from: string, name?: string, date = "2026-12-10T08:30:00.000Z"): EmailMessage => ({
  from: { ...(name ? { name } : {}), address: from },
  to: [],
  cc: [],
  subject: "x",
  date,
  attachments: [],
  headers: {},
});

// Arbre : Important (rester en place), Pro (gabarit propre) > Factures, Clients ({expediteur}), Newsletters (défaut).
const STRATEGY_PROFILE: ProfileContent = {
  ...PROFILE,
  categories: [
    { ...PROFILE.categories[0], target: { kind: "stay" } } as ProfileContent["categories"][number],
    {
      ...PROFILE.categories[1],
      target: { kind: "template", template: "{categorie}/{annee}" },
    } as ProfileContent["categories"][number],
    PROFILE.categories[2] as ProfileContent["categories"][number],
    {
      ...PROFILE.categories[3],
      target: { kind: "template", template: "Pro/Clients/{expediteur}" },
    } as ProfileContent["categories"][number],
    PROFILE.categories[4] as ProfileContent["categories"][number],
  ],
  strategy: {
    defaultTemplate: "{categorie}/{domaine}",
    fallbackFolder: null,
    domainAliases: { "edf.com": "edf.fr" },
  },
};

describe("calcul de l'Action", () => {
  test.each([
    [
      "défaut {categorie}/{domaine}",
      ["newsletters"],
      email("news@lemonde.fr"),
      null,
      ["Newsletters", "lemonde.fr"],
    ],
    [
      "domaine enregistré (sous-domaine retiré)",
      ["newsletters"],
      email("info@news.lemonde.fr"),
      null,
      ["Newsletters", "lemonde.fr"],
    ],
    [
      "domaine composé .co.uk",
      ["newsletters"],
      email("deals@mail.amazon.co.uk"),
      null,
      ["Newsletters", "amazon.co.uk"],
    ],
    ["alias de domaine", ["newsletters"], email("facture@clients.edf.com"), null, ["Newsletters", "edf.fr"]],
    [
      "héritage du gabarit de l'ancêtre, {categorie} = chemin complet",
      ["pro_factures"],
      email("a@edf.fr"),
      null,
      ["Pro", "Factures", "2026"],
    ],
    [
      "gabarit propre avec {expediteur} (nom affiché)",
      ["pro_clients"],
      email("paul@acme.io", "Paul / Acme"),
      null,
      ["Pro", "Clients", "Paul - Acme"],
    ],
    [
      "{expediteur} sans nom : adresse",
      ["pro_clients"],
      email("paul@acme.io"),
      null,
      ["Pro", "Clients", "paul@acme.io"],
    ],
    [
      "Dossier racine en préfixe",
      ["newsletters"],
      email("news@lemonde.fr"),
      "Tri",
      ["Tri", "Newsletters", "lemonde.fr"],
    ],
    [
      "la première Catégorie dans l'ordre de l'arbre décide",
      ["pro_factures", "newsletters"],
      email("a@edf.fr"),
      null,
      ["Pro", "Factures", "2026"],
    ],
  ] as const)("%s", (_label, retained, mail, root, folder) => {
    expect(computeAction(STRATEGY_PROFILE, [...retained], mail, root)).toEqual({
      kind: "move",
      folder: [...folder],
    });
  });

  test("« rester en place » prioritaire : l'email ne bouge pas même si une autre Catégorie déplacerait", () => {
    expect(computeAction(STRATEGY_PROFILE, ["important", "pro_factures"], email("a@edf.fr"), null)).toEqual({
      kind: "stay",
      reason: "category",
    });
  });

  test("sans Catégorie retenue : rien ne bouge, ou dossier de repli s'il est configuré (sous le Dossier racine)", () => {
    expect(computeAction(STRATEGY_PROFILE, [], email("a@edf.fr"), null)).toEqual({
      kind: "stay",
      reason: "uncertain",
    });
    const withFallback = {
      ...STRATEGY_PROFILE,
      strategy: { ...STRATEGY_PROFILE.strategy, fallbackFolder: "À trier" },
    };
    expect(computeAction(withFallback, [], email("a@edf.fr"), "Tri")).toEqual({
      kind: "move",
      folder: ["Tri", "À trier"],
    });
  });

  test("{mois} sur deux chiffres, à partir de la date de l'email", () => {
    const monthly = {
      ...STRATEGY_PROFILE,
      strategy: { ...STRATEGY_PROFILE.strategy, defaultTemplate: "{categorie}/{annee}/{mois}" },
    };
    expect(
      computeAction(monthly, ["newsletters"], email("a@b.fr", undefined, "2026-03-05T10:00:00Z"), null),
    ).toEqual({
      kind: "move",
      folder: ["Newsletters", "2026", "03"],
    });
  });
});
