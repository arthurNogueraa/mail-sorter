import { expect, test } from "bun:test";
import { buildFolderTree } from "../src/folder-tree";

test("transforme la liste plate des dossiers IMAP en arbre, accents et séparateur compris", () => {
  const tree = buildFolderTree([
    { path: "INBOX", name: "INBOX", delimiter: "/" },
    { path: "Pro/Factures", name: "Factures", delimiter: "/" },
    { path: "Pro", name: "Pro", delimiter: "/" },
    { path: "Été à trier", name: "Été à trier", delimiter: "/" },
  ]);
  expect(tree).toEqual([
    { path: "Été à trier", name: "Été à trier", children: [] },
    { path: "INBOX", name: "INBOX", children: [] },
    { path: "Pro", name: "Pro", children: [{ path: "Pro/Factures", name: "Factures", children: [] }] },
  ]);
});

test("crée les parents absents de la liste et gère le séparateur « . »", () => {
  expect(buildFolderTree([{ path: "INBOX.Archives.2026", name: "2026", delimiter: "." }])).toEqual([
    {
      path: "INBOX",
      name: "INBOX",
      children: [
        {
          path: "INBOX.Archives",
          name: "Archives",
          children: [{ path: "INBOX.Archives.2026", name: "2026", children: [] }],
        },
      ],
    },
  ]);
});
