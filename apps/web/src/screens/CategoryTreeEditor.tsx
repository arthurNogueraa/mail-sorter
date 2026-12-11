import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CategoryDef, CategoryTarget } from "@mail-sorter/core";
import { useState } from "react";
import {
  addCategory,
  type FlatNode,
  flattenTree,
  moveCategory,
  removeCategory,
  renameCategory,
} from "../category-tree";

type Props = {
  categories: CategoryDef[];
  /** Identifiants déjà enregistrés : ils restent stables quand on renomme. */
  savedIds: Set<string>;
  onChange: (next: CategoryDef[]) => void;
};

/** Arbre de Catégories : l'ordre affiché est l'ordre de l'arbre, donc la priorité. */
export function CategoryTreeEditor({ categories, savedIds, onChange }: Props) {
  const [draft, setDraft] = useState("");
  const flat = flattenTree(categories);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(e: DragEndEvent) {
    const active = flat.find((n) => n.id === e.active.id);
    const over = flat.find((n) => n.id === e.over?.id);
    if (!active || !over || active.id === over.id) return;
    // La Catégorie déplacée prend la place de celle qu'elle survole, parmi les sœurs de celle-ci.
    const siblings = categories.filter((c) => c.parentId === over.parentId && c.id !== active.id);
    const overIndex = siblings.findIndex((c) => c.id === over.id);
    const movingDown = flat.indexOf(active) < flat.indexOf(over);
    onChange(
      moveCategory(categories, String(active.id), over.parentId, movingDown ? overIndex + 1 : overIndex),
    );
  }

  const update = (id: string, patch: Partial<CategoryDef>) =>
    onChange(categories.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  return (
    <div className="tree-editor">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={flat.map((n) => n.id)} strategy={verticalListSortingStrategy}>
          <ul aria-label="Catégories" className="cat-list">
            {flat.map((n) => (
              <CategoryRow
                key={n.id}
                node={n}
                onRename={(name) =>
                  onChange(renameCategory(categories, n.id, name, { rederiveId: !savedIds.has(n.id) }))
                }
                onUpdate={(patch) => update(n.id, patch)}
                onAddChild={() => onChange(addCategory(categories, "Catégorie", n.id))}
                onRemove={() => onChange(removeCategory(categories, n.id))}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <div className="row">
        <input
          aria-label="Nouvelle Catégorie"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Nom de la Catégorie"
        />
        <button
          type="button"
          onClick={() => {
            if (!draft.trim()) return;
            onChange(addCategory(categories, draft.trim(), null));
            setDraft("");
          }}
        >
          Ajouter la Catégorie
        </button>
      </div>
      <p className="muted small">
        Glissez une Catégorie par sa poignée (ou au clavier : Espace, flèches, Espace) : l'ordre est la
        priorité quand un email reçoit plusieurs Catégories.
      </p>
    </div>
  );
}

function CategoryRow({
  node,
  onRename,
  onUpdate,
  onAddChild,
  onRemove,
}: {
  node: FlatNode;
  onRename: (name: string) => void;
  onUpdate: (patch: Partial<CategoryDef>) => void;
  onAddChild: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } = useSortable({
    id: node.id,
  });
  const targetKind = node.target?.kind ?? "inherit";
  const setTarget = (t: CategoryTarget | undefined) => onUpdate({ target: t });
  return (
    <li
      ref={setNodeRef}
      className="cat-row"
      style={{ transform: CSS.Transform.toString(transform), transition, marginLeft: node.depth * 24 }}
    >
      <button
        type="button"
        className="handle"
        ref={setActivatorNodeRef}
        aria-label={`Déplacer ${node.name}`}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      <div className="cat-fields">
        <div className="row">
          <input
            aria-label={`Nom de la Catégorie ${node.id}`}
            value={node.name}
            onChange={(e) => onRename(e.target.value)}
          />
          <input
            aria-label={`Seuil de ${node.name}`}
            type="number"
            min={0}
            max={1}
            step={0.05}
            placeholder="seuil global"
            value={node.threshold ?? ""}
            onChange={(e) =>
              onUpdate({ threshold: e.target.value === "" ? undefined : Number(e.target.value) })
            }
          />
          <select
            aria-label={`Rangement de ${node.name}`}
            value={targetKind}
            onChange={(e) =>
              setTarget(
                e.target.value === "inherit"
                  ? undefined
                  : e.target.value === "stay"
                    ? { kind: "stay" }
                    : { kind: "template", template: "{categorie}/{domaine}" },
              )
            }
          >
            <option value="inherit">Gabarit hérité</option>
            <option value="template">Gabarit propre</option>
            <option value="stay">Rester en place</option>
          </select>
          {node.target?.kind === "template" && (
            <input
              aria-label={`Gabarit de ${node.name}`}
              value={node.target.template}
              onChange={(e) => setTarget({ kind: "template", template: e.target.value })}
            />
          )}
        </div>
        <input
          aria-label={`Description de ${node.name}`}
          value={node.description}
          placeholder="Description lue par le modèle"
          onChange={(e) => onUpdate({ description: e.target.value })}
        />
      </div>
      <div className="row">
        <button
          type="button"
          className="secondary small"
          aria-label={`Ajouter une sous-Catégorie à ${node.name}`}
          onClick={onAddChild}
        >
          + sous-Catégorie
        </button>
        <button
          type="button"
          className="secondary small"
          aria-label={`Supprimer ${node.name}`}
          onClick={onRemove}
        >
          Supprimer
        </button>
      </div>
    </li>
  );
}
