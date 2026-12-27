import { Tooltip as Primitive } from 'radix-ui';
import type { ComponentProps, ReactElement } from 'react';
import { Kbd } from './kbd';

export const TooltipProvider = Primitive.Provider;

interface TooltipProps extends Pick<ComponentProps<typeof Primitive.Content>, 'side'> {
  label: string;
  /** Shortcut to show next to the label. */
  keys?: string | undefined;
  children: ReactElement;
}

export function Tooltip({ label, keys, side = 'bottom', children }: TooltipProps) {
  return (
    <Primitive.Root>
      <Primitive.Trigger
        asChild
        // A menu gives the focus back to its button when it closes. That is no reason to explain the button again.
        onFocus={(event) => {
          if (!event.currentTarget.matches(':focus-visible')) event.preventDefault();
        }}
      >
        {children}
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-60 flex items-center gap-2 rounded-md bg-foreground px-2 py-1 text-xs text-background shadow-md animate-in fade-in-0 select-none"
        >
          {label}
          {keys && <Kbd keys={keys} />}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
