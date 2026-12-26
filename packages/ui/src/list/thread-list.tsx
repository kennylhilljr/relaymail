import type { Thread } from '@relaymail/mail-core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { useLabels, useMyEmails } from '../app/queries';
import { useNow } from '../lib/use-now';
import { useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { rowId, ThreadRow } from './thread-row';

const HEIGHTS = {
  stacked: { comfortable: 78, compact: 52 },
  wide: { comfortable: 42, compact: 34 },
};

/** How far each list was scrolled, so coming back lands in the same spot. */
const offsets = new Map<string, number>();

interface ThreadListProps {
  threads: readonly Thread[];
  /** Names the list for screen readers. */
  label: string;
  /** Remembers the scroll position under this key. Give the component the same React key. */
  place: string;
  wide: boolean;
}

/** Only the rows on screen exist, so 10,000 conversations scroll as smoothly as 10. */
export function ThreadList({ threads, label, place, wide }: ThreadListProps) {
  const density = useSettings((settings) => settings.density);
  const activeId = useUi((ui) => ui.activeId);
  const selectedIds = useUi((ui) => ui.selectedIds);
  const labels = useLabels();
  const mine = useMyEmails();
  const now = useNow();
  const scroller = useRef<HTMLDivElement>(null);
  const height = HEIGHTS[wide ? 'wide' : 'stacked'][density];

  // eslint-disable-next-line react-hooks/incompatible-library -- only matters with React Compiler, which isn't used
  const virtualizer = useVirtualizer({
    count: threads.length,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => threads[index]?.id ?? index,
    estimateSize: () => height,
    overscan: 8,
    initialOffset: () => offsets.get(place) ?? 0,
    onChange: ({ scrollOffset }) => offsets.set(place, scrollOffset ?? 0),
  });
  useEffect(() => virtualizer.measure(), [virtualizer, height]);

  const activeIndex = useMemo(() => threads.findIndex(({ id }) => id === activeId), [threads, activeId]);
  const showActive = useEffectEvent(() => {
    if (activeIndex !== -1) virtualizer.scrollToIndex(activeIndex);
  });
  // Follows the keyboard, but stays put when new mail moves the row.
  useEffect(() => showActive(), [activeId]);

  const rows = virtualizer.getVirtualItems();
  const isActiveMounted = rows.some(({ index }) => index === activeIndex);
  return (
    <div
      ref={scroller}
      id="thread-list"
      role="grid"
      aria-label={label}
      aria-rowcount={threads.length}
      aria-multiselectable
      aria-activedescendant={activeId !== null && isActiveMounted ? rowId(activeId) : undefined}
      tabIndex={0}
      className="isolate min-h-0 flex-1 overflow-y-auto focus-visible:outline-offset-[-2px]"
    >
      {/* The rows are below the focus ring of the list, so that no row hides a part of it. */}
      <div role="rowgroup" className="relative -z-10" style={{ height: virtualizer.getTotalSize() }}>
        {rows.map(({ index, start, size }) => {
          const thread = threads[index];
          return (
            thread && (
              <ThreadRow
                key={thread.id}
                thread={thread}
                index={index}
                top={start}
                height={size}
                wide={wide}
                compact={density === 'compact'}
                isActive={index === activeIndex}
                isSelected={selectedIds.has(thread.id)}
                labels={labels}
                mine={mine}
                now={now}
              />
            )
          );
        })}
      </div>
    </div>
  );
}
