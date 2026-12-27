import { cn } from '../../lib/cn';
import { keyCaps } from '../../lib/keys';

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  return (
    <kbd className={cn('inline-flex gap-0.5 font-sans text-[11px]', className)}>
      {keyCaps(keys).map((cap, index) => (
        <span
          key={index}
          className="grid h-4.5 min-w-4.5 place-items-center rounded-[4px] border border-current/25 px-1 leading-none"
        >
          {cap}
        </span>
      ))}
    </kbd>
  );
}
