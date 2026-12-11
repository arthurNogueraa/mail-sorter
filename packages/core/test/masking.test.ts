import { expect, test } from "bun:test";
import { maskSensitive } from "../src/masking";

test("masque e-mails (domaine conservé), téléphones, IBAN et cartes ; même valeur, même jeton", () => {
  const text = [
    "De : Paul <paul.martin@acme.io>",
    "Rappelez-moi au 06 12 34 56 78 ou au +33 6 12 34 56 78.",
    "IBAN : FR76 3000 6000 0112 3456 7890 189",
    "Carte : 4970 1012 3456 7890",
    "Copie à paul.martin@acme.io",
  ].join("\n");
  const masked = maskSensitive(text);
  expect(masked).toContain("[EMAIL_1]@acme.io");
  expect(masked.match(/\[EMAIL_1\]@acme\.io/g)).toHaveLength(2);
  expect(masked).not.toContain("paul.martin");
  expect(masked).toContain("[TEL_1]");
  expect(masked).not.toContain("12 34 56 78");
  expect(masked).toContain("[IBAN_1]");
  expect(masked).not.toContain("FR76");
  expect(masked).toContain("[CARTE_1]");
  expect(masked).not.toContain("4970");
});

test("ne touche pas aux montants, dates et numéros de facture courts", () => {
  const text = "Facture 2026-114 du 10/12/2026 : 84,20 € (réf. 123456).";
  expect(maskSensitive(text)).toBe(text);
});
