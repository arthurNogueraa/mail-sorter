import { expect, test } from "bun:test";
import { imapPath, imapPathLevels } from "../src/imap-path";

test("joint les segments avec le séparateur de la Boîte", () => {
  expect(imapPath(["Pro", "Factures", "edf.fr"], "/")).toBe("Pro/Factures/edf.fr");
});

test("sur un serveur à « . », un point dans un segment devient « _ »", () => {
  expect(imapPath(["Pro", "Factures", "edf.fr"], ".")).toBe("Pro.Factures.edf_fr");
  expect(imapPath(["Notes/Brouillons"], "/")).toBe("Notes_Brouillons");
});

test("liste les niveaux à créer, du parent à la feuille", () => {
  expect(imapPathLevels(["Tri", "Pro", "edf.fr"], ".")).toEqual(["Tri", "Tri.Pro", "Tri.Pro.edf_fr"]);
});
