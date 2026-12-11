import { expect, test } from "bun:test";
import { splitMbox } from "../src/mbox";

test("découpe un fichier mbox en messages, lignes « >From » rétablies", () => {
  const mbox = [
    "From alice@x.fr Mon Dec  1 10:00:00 2026",
    "Subject: Un",
    "",
    "Bonjour",
    ">From le début de ligne échappé",
    "",
    "From bob@y.fr Tue Dec  2 11:00:00 2026",
    "Subject: Deux",
    "",
    "Salut",
    "",
  ].join("\n");
  const parts = splitMbox(mbox);
  expect(parts).toHaveLength(2);
  expect(parts[0]).toBe("Subject: Un\n\nBonjour\nFrom le début de ligne échappé\n");
  expect(parts[1]).toBe("Subject: Deux\n\nSalut\n");
});

test("fichier vide ou sans séparateur : aucun message", () => {
  expect(splitMbox("")).toEqual([]);
  expect(splitMbox("Subject: pas un mbox\n\ntexte")).toEqual([]);
});
