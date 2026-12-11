/**
 * Liste réordonnable par glisser-déposer (dnd-kit). On attrape un élément par
 * sa poignée ; les autres glissent pour lui faire de la place. Au clavier :
 * Espace pour attraper, flèches pour déplacer, Espace pour lâcher.
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function SortableList<T extends { id: number }>({
  items,
  onReorder,
  renderItem,
}: {
  items: T[];
  onReorder: (orderedIds: number[]) => void;
  renderItem: (item: T, handle: ReactNode) => ReactNode;
}) {
  // Ordre affiché tout de suite, sans attendre la réponse de la base.
  // Resynchronisé seulement quand l'ordre venu de la base change vraiment.
  const key = items.map((i) => i.id).join(',');
  const [order, setOrder] = useState(items.map((i) => i.id));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setOrder(items.map((i) => i.id)), [key]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const byId = new Map(items.map((i) => [i.id, i]));

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const next = arrayMove(order, order.indexOf(Number(active.id)), order.indexOf(Number(over.id)));
    setOrder(next);
    onReorder(next);
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
      <SortableContext items={order} strategy={verticalListSortingStrategy}>
        {order.map((id) => {
          const item = byId.get(id);
          return item ? <SortableRow key={id} id={id}>{(handle) => renderItem(item, handle)}</SortableRow> : null;
        })}
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({ id, children }: { id: number; children: (handle: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const handle = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      aria-label="Déplacer"
      className="flex h-8 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted hover:text-fg active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <GripVertical size={15} />
    </button>
  );
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative rounded-xl', isDragging && 'z-10 bg-raised shadow-2xl')}
    >
      {children(handle)}
    </div>
  );
}
