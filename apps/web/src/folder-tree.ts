export type FlatFolder = { path: string; name: string; delimiter?: string | null };
export type FolderNode = { path: string; name: string; children: FolderNode[] };

/** Liste plate IMAP → arbre trié (ordre alphabétique français), parents manquants recréés. */
export function buildFolderTree(folders: FlatFolder[]): FolderNode[] {
  const roots: FolderNode[] = [];
  const byPath = new Map<string, FolderNode>();
  const ensure = (path: string, name: string, parentPath: string | null): FolderNode => {
    const existing = byPath.get(path);
    if (existing) return existing;
    const node: FolderNode = { path, name, children: [] };
    byPath.set(path, node);
    (parentPath === null ? roots : (byPath.get(parentPath)?.children ?? roots)).push(node);
    return node;
  };
  for (const f of folders) {
    const parts = f.delimiter ? f.path.split(f.delimiter) : [f.path];
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join(f.delimiter ?? "");
      const parent = i === 0 ? null : parts.slice(0, i).join(f.delimiter ?? "");
      ensure(path, i === parts.length - 1 ? f.name : part, parent);
    });
  }
  const sort = (nodes: FolderNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    for (const n of nodes) sort(n.children);
    return nodes;
  };
  return sort(roots);
}
