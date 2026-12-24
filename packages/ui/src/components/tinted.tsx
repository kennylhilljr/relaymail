import type { Address, Color, Label } from '@relaymail/mail-core';
import { X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '../lib/cn';
import { initials, personColor } from '../lib/format';

/** Sets the color that the `tint` utility uses. */
export function tint(color: Color): CSSProperties {
  return { '--tint': `var(--label-${color})` } as CSSProperties;
}

export function Avatar({ person, className }: { person: Address; className?: string }) {
  return (
    <span
      aria-hidden
      style={tint(personColor(person.email))}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold tint',
        className,
      )}
    >
      {initials(person)}
    </span>
  );
}

export function LabelChip({ label, onRemove }: { label: Label; onRemove?: () => void }) {
  return (
    <span
      style={tint(label.color)}
      className="inline-flex h-4.5 max-w-32 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-[11px] font-medium tint"
    >
      <span className="truncate">{label.name}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove label ${label.name}`} onClick={onRemove}>
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}
