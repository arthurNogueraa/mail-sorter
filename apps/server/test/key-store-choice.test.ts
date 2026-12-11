import { expect, test } from "bun:test";
import { chooseKeyStore } from "../src/secrets/key-store-choice";

test("serveur : toujours un fichier", () => {
  expect(chooseKeyStore({ desktop: false, keychainAvailable: true, previous: undefined })).toBe("file");
});
test("app installée : trousseau s'il est disponible", () => {
  expect(chooseKeyStore({ desktop: true, keychainAvailable: true, previous: "file" })).toBe("keychain");
});
test("trousseau absent dès le départ : repli sur fichier", () => {
  expect(chooseKeyStore({ desktop: true, keychainAvailable: false, previous: undefined })).toBe("file");
  expect(chooseKeyStore({ desktop: true, keychainAvailable: false, previous: "file" })).toBe("file");
});
test("clé déjà dans le trousseau devenu inaccessible : refus de démarrer, jamais de clé neuve", () => {
  expect(chooseKeyStore({ desktop: true, keychainAvailable: false, previous: "keychain" })).toBe("refuse");
});
