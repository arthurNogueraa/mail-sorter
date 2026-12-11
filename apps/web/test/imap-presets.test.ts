import { expect, test } from "bun:test";
import { imapPresetFor } from "../src/imap-presets";

test("serveur IMAP connu déduit de l'adresse, en TLS sur le port 993", () => {
  expect(imapPresetFor("marie.dupont@gmail.com")).toMatchObject({
    host: "imap.gmail.com",
    port: 993,
    security: "tls",
  });
  expect(imapPresetFor("Jean@Orange.fr")).toMatchObject({ host: "imap.orange.fr" });
  expect(imapPresetFor("x@hotmail.fr")).toMatchObject({ host: "outlook.office365.com" });
  expect(imapPresetFor("x@icloud.com")).toMatchObject({ host: "imap.mail.me.com" });
});

test("les fournisseurs qui exigent un mot de passe d'application le disent", () => {
  expect(imapPresetFor("a@gmail.com")?.note).toContain("mot de passe d'application");
  expect(imapPresetFor("a@free.fr")?.note).toBeUndefined();
});

test("domaine inconnu ou adresse incomplète : pas de proposition", () => {
  expect(imapPresetFor("contact@mon-entreprise.fr")).toBeNull();
  expect(imapPresetFor("gmail.com")).toBeNull();
  expect(imapPresetFor("")).toBeNull();
});
