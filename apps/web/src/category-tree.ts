import type { CategoryDef } from "@mail-sorter/core";

export type FlatNode = CategoryDef & { depth: number };

/** Parcours en profondeur dans l'ordre de la liste : c'est l'ordre de l'arbre, donc la priorité. */
export function flattenTree(categories: CategoryDef[]): FlatNode[] {
  const out: FlatNode[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const c of categories.filter((x) => x.parentId === parentId)) {
      out.push({ ...c, depth });
      visit(c.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

const normalize = (categories: CategoryDef[]): CategoryDef[] =>
  flattenTree(categories).map(({ depth: _d, ...c }) => c);

function descendants(categories: CategoryDef[], id: string): Set<string> {
  const found = new Set<string>();
  const walk = (p: string) => {
    for (const c of categories.filter((x) => x.parentId === p)) {
      found.add(c.id);
      walk(c.id);
    }
  };
  walk(id);
  return found;
}

/** Place `id` (avec son sous-arbre) sous `parentId`, à la position `index` parmi ses nouvelles sœurs. */
export function moveCategory(
  categories: CategoryDef[],
  id: string,
  parentId: string | null,
  index: number,
): CategoryDef[] {
  if (parentId === id || (parentId !== null && descendants(categories, id).has(parentId))) return categories;
  const moved = categories.find((c) => c.id === id);
  if (!moved) return categories;
  const others = categories.filter((c) => c.id !== id);
  const siblings = others.filter((c) => c.parentId === parentId);
  const updated = { ...moved, parentId };
  const before = siblings[index];
  const insertAt = before ? others.indexOf(before) : others.length;
  return normalize([...others.slice(0, insertAt), updated, ...others.slice(insertAt)]);
}

export function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "categorie"
  );
}

/** Ajoute une Catégorie en dernière position sous `parentId`, avec un identifiant stable et unique. */
export function addCategory(categories: CategoryDef[], name: string, parentId: string | null): CategoryDef[] {
  const base = parentId ? `${parentId}_${slugify(name)}` : slugify(name);
  const taken = new Set(categories.map((c) => c.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  return normalize([...categories, { id, name, description: "", parentId }]);
}

/** Supprime une Catégorie et toutes ses descendantes. */
export function removeCategory(categories: CategoryDef[], id: string): CategoryDef[] {
  const gone = descendants(categories, id).add(id);
  return categories.filter((c) => !gone.has(c.id));
}

/**
 * Renomme une Catégorie. Si elle n'a jamais été enregistrée, son identifiant suit le nouveau nom
 * (et ses enfants sont rattachés au nouvel identifiant) ; sinon l'identifiant reste stable.
 */
export function renameCategory(
  categories: CategoryDef[],
  id: string,
  name: string,
  { rederiveId }: { rederiveId: boolean },
): CategoryDef[] {
  const target = categories.find((c) => c.id === id);
  if (!target) return categories;
  let newId = id;
  if (rederiveId) {
    const base = target.parentId ? `${target.parentId}_${slugify(name)}` : slugify(name);
    const taken = new Set(categories.filter((c) => c.id !== id).map((c) => c.id));
    newId = base;
    for (let n = 2; taken.has(newId); n++) newId = `${base}_${n}`;
  }
  return categories.map((c) => {
    if (c.id === id) return { ...c, id: newId, name };
    if (c.parentId === id) return { ...c, parentId: newId };
    return c;
  });
}
