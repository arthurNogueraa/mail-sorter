import { describe, expect, test } from "bun:test";
import type { CategoryDef } from "@mail-sorter/core";
import { addCategory, flattenTree, moveCategory, removeCategory, renameCategory } from "../src/category-tree";

const c = (id: string, parentId: string | null = null): CategoryDef => ({
  id,
  name: id,
  description: "",
  parentId,
});
// Important, Pro > (Factures, Clients), Newsletters
const TREE = [c("important"), c("pro"), c("pro_factures", "pro"), c("pro_clients", "pro"), c("newsletters")];
const ids = (cats: CategoryDef[]) => cats.map((x) => `${x.id}<${x.parentId ?? ""}`);

describe("arbre de Catégories (ordre de l'arbre = priorité)", () => {
  test("aplatit l'arbre en parcours en profondeur avec la profondeur de chaque Catégorie", () => {
    expect(flattenTree(TREE).map((n) => [n.id, n.depth])).toEqual([
      ["important", 0],
      ["pro", 0],
      ["pro_factures", 1],
      ["pro_clients", 1],
      ["newsletters", 0],
    ]);
  });

  test("réordonne parmi les sœurs", () => {
    expect(ids(moveCategory(TREE, "pro_clients", "pro", 0))).toEqual([
      "important<",
      "pro<",
      "pro_clients<pro",
      "pro_factures<pro",
      "newsletters<",
    ]);
  });

  test("déplace une Catégorie avec tout son sous-arbre (ex. Pro tout en bas)", () => {
    expect(ids(moveCategory(TREE, "pro", null, 2))).toEqual([
      "important<",
      "newsletters<",
      "pro<",
      "pro_factures<pro",
      "pro_clients<pro",
    ]);
  });

  test("change de parent (Newsletters devient une sous-Catégorie de Pro)", () => {
    expect(ids(moveCategory(TREE, "newsletters", "pro", 2))).toEqual([
      "important<",
      "pro<",
      "pro_factures<pro",
      "pro_clients<pro",
      "newsletters<pro",
    ]);
  });

  test("refuse de placer une Catégorie sous elle-même ou sous sa descendante", () => {
    expect(moveCategory(TREE, "pro", "pro_factures", 0)).toEqual(TREE);
    expect(moveCategory(TREE, "pro", "pro", 0)).toEqual(TREE);
  });

  test("ajoute une Catégorie avec un identifiant dérivé du nom (accents retirés) et unique", () => {
    const once = addCategory(TREE, "Relevés bancaires", "pro");
    expect(once.at(-2)).toMatchObject({
      id: "pro_releves_bancaires",
      name: "Relevés bancaires",
      parentId: "pro",
    });
    const twice = addCategory(once, "Relevés bancaires", "pro");
    expect(twice.filter((x) => x.id.startsWith("pro_releves_bancaires")).map((x) => x.id)).toEqual([
      "pro_releves_bancaires",
      "pro_releves_bancaires_2",
    ]);
    expect(addCategory(TREE, "Famille", null).at(-1)).toMatchObject({ id: "famille", parentId: null });
  });

  test("supprime une Catégorie et tout son sous-arbre", () => {
    expect(ids(removeCategory(TREE, "pro"))).toEqual(["important<", "newsletters<"]);
  });

  test("renommer une Catégorie jamais enregistrée re-dérive son identifiant (et celui du parent de ses enfants)", () => {
    const fresh = addCategory(addCategory(TREE, "Catégorie", "pro"), "Sous", "pro_categorie");
    const renamed = renameCategory(fresh, "pro_categorie", "Relevés", { rederiveId: true });
    expect(renamed.find((x) => x.name === "Relevés")?.id).toBe("pro_releves");
    expect(renamed.find((x) => x.name === "Sous")?.parentId).toBe("pro_releves");
  });

  test("renommer une Catégorie enregistrée garde son identifiant stable", () => {
    const renamed = renameCategory(TREE, "pro_factures", "Factures fournisseurs", { rederiveId: false });
    expect(renamed.find((x) => x.id === "pro_factures")?.name).toBe("Factures fournisseurs");
  });
});
