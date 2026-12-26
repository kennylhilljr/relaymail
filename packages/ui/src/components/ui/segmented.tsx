import type { LucideIcon } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { cn } from '../../lib/cn';

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon; count?: number }[];
  onValueChange: (value: T) => void;
  className?: string;
}

/** A row of choices where exactly one is on. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onValueChange,
  className,
}: SegmentedProps<T>) {
  return (
    <RadioGroup.Root
      aria-label={label}
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      className={cn('inline-flex flex-wrap rounded-[7px] bg-accent p-0.5', className)}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          className="flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-xs"
        >
          {option.icon && <option.icon className="size-3.5" aria-hidden />}
          {option.label}
          {option.count ? <span className="tabular-nums opacity-80">{option.count}</span> : null}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
