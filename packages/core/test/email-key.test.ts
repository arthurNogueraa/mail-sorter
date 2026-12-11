import { expect, test } from "bun:test";
import { emailKey } from "../src/email-key";

test("le Message-ID normalisé sert de clé (chevrons, espaces et casse ignorés)", () => {
  expect(emailKey({ messageId: " <Facture-123@EDF.fr> " })).toBe("mid:facture-123@edf.fr");
  expect(emailKey({ messageId: "facture-123@edf.fr" })).toBe("mid:facture-123@edf.fr");
});

test("sans Message-ID : empreinte stable de l'expéditeur, la date, le sujet et la taille", () => {
  const meta = { from: "factures@edf.fr", date: "2026-12-10T08:30:00.000Z", subject: "Facture", size: 2048 };
  const k = emailKey(meta);
  expect(k).toMatch(/^fp:[0-9a-f]{32}$/);
  expect(emailKey({ ...meta })).toBe(k);
  expect(emailKey({ ...meta, subject: "Autre" })).not.toBe(k);
  expect(emailKey({ ...meta, messageId: "" })).toBe(k);
});
