import { useState, type DragEvent } from 'react';

const TYPE = 'application/x-relaymail-threads';

/** Starts dragging conversations, with a small label under the pointer instead of a copy of the row. */
export function startThreadDrag(event: DragEvent, ids: readonly string[], label: string): void {
  event.dataTransfer.effectAllowed = 'copyMove';
  event.dataTransfer.setData(TYPE, ids.join('\n'));
  const ghost = document.createElement('div');
  ghost.textContent = label;
  ghost.className =
    'fixed -top-40 left-0 max-w-64 truncate rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background';
  document.body.append(ghost);
  event.dataTransfer.setDragImage(ghost, -8, 8);
  // The browser takes its picture before the next task.
  setTimeout(() => ghost.remove(), 0);
}

/** Makes an element accept dragged conversations. */
export function useThreadDrop(onThreads: (ids: string[], event: DragEvent) => void) {
  const [isOver, setIsOver] = useState(false);
  return {
    isOver,
    dropProps: {
      onDragOver(event: DragEvent) {
        if (!event.dataTransfer.types.includes(TYPE)) return;
        event.preventDefault();
        setIsOver(true);
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
      },
      onDrop(event: DragEvent) {
        setIsOver(false);
        const ids = event.dataTransfer.getData(TYPE);
        if (!ids) return;
        event.preventDefault();
        onThreads(ids.split('\n'), event);
      },
    },
  };
}
