import type { CalendarEvent } from '@relaymail/mail-core';
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';

type Point = Pick<PointerEvent, 'clientX' | 'clientY'>;

/** Less than this is a click by an unsteady hand. In pixels. */
const THRESHOLD = 4;

/** The click that ends a drag would open what was dragged. */
function swallowNextClick(): void {
  const done = new AbortController();
  const options = { capture: true, signal: done.signal };
  window.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      done.abort();
    },
    options,
  );
  // Whoever presses again means it.
  window.addEventListener('pointerdown', () => done.abort(), options);
  window.addEventListener('keydown', () => done.abort(), options);
}

/**
 * Follows the pointer until it is let go. Escape gives up. It listens on the window, because the element that was
 * grabbed may be drawn somewhere else in the meantime.
 */
export function startDrag(
  down: ReactPointerEvent,
  onMove: (point: Point) => void,
  onEnd: (isDropped: boolean) => void,
): void {
  if (down.button !== 0) return;
  const { clientX, clientY, pointerId } = down;
  const done = new AbortController();
  const options = { capture: true, signal: done.signal };
  let isMoving = false;
  const end = (isDropped: boolean) => {
    done.abort();
    if (!isMoving) return;
    swallowNextClick();
    onEnd(isDropped);
  };
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== pointerId) return;
      isMoving ||= Math.hypot(event.clientX - clientX, event.clientY - clientY) >= THRESHOLD;
      if (isMoving) onMove(event);
    },
    options,
  );
  window.addEventListener('pointerup', () => end(true), options);
  window.addEventListener('pointercancel', () => end(false), options);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !isMoving) return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    },
    options,
  );
}

/** The events with the one that is being dragged where it would go. */
export function useMovedEvents(events: readonly CalendarEvent[]) {
  const [moved, setMoved] = useState<CalendarEvent | null>(null);
  const [seen, setSeen] = useState(events);
  // Saved events take over from here, also when the drag was undone.
  if (seen !== events) {
    setSeen(events);
    setMoved(null);
  }
  const shown = useMemo(
    () => (moved ? events.map((event) => (event.id === moved.id ? moved : event)) : events),
    [events, moved],
  );
  return [shown, setMoved] as const;
}

export type ShowMoved = (event: CalendarEvent | null) => void;

/** Drags an event. `change` returns what it would be with the pointer there, or null where nothing can be dropped. */
export function dragEvent(
  down: ReactPointerEvent,
  event: CalendarEvent,
  change: (point: Point) => CalendarEvent | null,
  show: ShowMoved,
  save: (event: CalendarEvent) => void,
): void {
  let moved = event;
  startDrag(
    down,
    (point) => {
      moved = change(point) ?? moved;
      show(moved);
    },
    (isDropped) => {
      const isSame = moved.startsAt === event.startsAt && moved.endsAt === event.endsAt;
      if (isDropped && !isSame) save(moved);
      else show(null);
    },
  );
}

/** The day whose cell is at this point. */
export function dayAt({ clientX, clientY }: Point): number | null {
  const cell = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-date]');
  return cell ? new Date(`${cell.dataset.date}T00:00`).getTime() : null;
}
