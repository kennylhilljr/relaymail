import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker, type DayPickerProps } from 'react-day-picker';
import { cn } from '../../lib/cn';
import { buttonVariants } from './button';

const arrow = buttonVariants({ variant: 'ghost', size: 'icon-sm' });

/** A month grid. It always has six weeks, so nothing below it moves when the month changes. */
export function Calendar({ className, ...props }: DayPickerProps) {
  return (
    <DayPicker
      showOutsideDays
      fixedWeeks
      className={cn('relative select-none', className)}
      classNames={{
        nav: 'absolute top-0 right-0 flex',
        button_previous: arrow,
        button_next: arrow,
        month_caption: 'flex h-7 items-center px-1.5 font-semibold',
        month_grid: 'mt-1 w-full table-fixed border-collapse',
        weekday: 'h-6 text-[11px] font-medium text-muted-foreground',
        day: 'group/day relative p-0 text-center',
        day_button:
          'relative mx-auto grid size-8 place-items-center rounded-full tabular-nums hover:bg-accent group-data-[outside]/day:text-muted-foreground group-data-[selected]/day:bg-primary group-data-[selected]/day:text-primary-foreground',
        today: 'font-bold text-link',
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />,
      }}
      {...props}
    />
  );
}
