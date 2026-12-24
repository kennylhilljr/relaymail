import type { Color } from '@relaymail/mail-core';
import type { LucideIcon } from 'lucide-react';
import { useRuntime } from '../app/runtime-context';
import { tint } from '../components/tinted';
import { Tooltip } from '../components/ui/tooltip';
import { cn } from '../lib/cn';
import { useThreadDrop } from '../lib/thread-drag';
import { placeOf, useUi, type AppView } from '../state/ui';

export interface NavItemProps {
  view: AppView;
  label: string;
  /** Labels have a colored dot instead of an icon. */
  icon: LucideIcon | Color;
  count?: number | undefined;
  keys?: string | undefined;
  /** How deep it sits in the folder tree. */
  depth?: number;
  /** Hides the text, for the collapsed sidebar. */
  iconOnly?: boolean;
  /** What happens when mail is dropped on it. */
  onThreads?: (ids: string[]) => void;
}

export function NavItem({
  view,
  label,
  icon: Icon,
  count,
  keys,
  depth = 0,
  iconOnly = false,
  onThreads,
}: NavItemProps) {
  const { actions } = useRuntime();
  const isCurrent = useUi((ui) => placeOf(ui.view) === placeOf(view));
  const { isOver, dropProps } = useThreadDrop((ids) => onThreads?.(ids));

  const button = (
    <button
      type="button"
      aria-current={isCurrent ? 'page' : undefined}
      aria-label={iconOnly ? label : undefined}
      onClick={() => actions.go(view)}
      style={{ paddingLeft: iconOnly ? undefined : 8 + depth * 14 }}
      className={cn(
        'flex h-7.5 w-full items-center gap-2.5 rounded-md pr-2 text-left select-none hover:bg-sidebar-accent',
        isCurrent && 'bg-sidebar-accent font-semibold',
        isOver && 'bg-selected outline-2 outline-ring',
        iconOnly && 'mx-auto size-9 justify-center p-0',
      )}
      {...(onThreads ? dropProps : {})}
    >
      {typeof Icon === 'string' ? (
        <span className="mx-[3px] size-2.5 shrink-0 rounded-full bg-(--tint)" style={tint(Icon)} />
      ) : (
        <Icon
          className={cn('size-4 shrink-0', isCurrent ? 'text-link' : 'text-muted-foreground')}
          aria-hidden
        />
      )}
      {!iconOnly && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!iconOnly && count ? (
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      ) : null}
    </button>
  );
  if (!iconOnly) return button;
  return (
    <Tooltip label={label} keys={keys} side="right">
      {button}
    </Tooltip>
  );
}
