import { Slider as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

type SliderProps = Omit<ComponentProps<typeof Primitive.Root>, 'value' | 'onValueChange'> & {
  label: string;
  value: number;
  /** What the value stands for, when the number alone says nothing. */
  valueText?: string;
  onValueChange: (value: number) => void;
};

export function Slider({ label, value, valueText, onValueChange, className, ...props }: SliderProps) {
  return (
    <Primitive.Root
      data-slot="slider"
      value={[value]}
      onValueChange={([next]) => next !== undefined && onValueChange(next)}
      className={cn('relative flex h-5 w-40 touch-none items-center select-none', className)}
      {...props}
    >
      <Primitive.Track className="relative h-1 grow rounded-full bg-input">
        <Primitive.Range className="absolute h-full rounded-full bg-primary" />
      </Primitive.Track>
      <Primitive.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-4 rounded-full border border-input bg-white shadow-sm"
      />
    </Primitive.Root>
  );
}
