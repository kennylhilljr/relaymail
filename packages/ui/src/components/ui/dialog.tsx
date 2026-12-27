import { X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { useRef, type ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './button';

export const Dialog = Primitive.Root;

interface DialogContentProps extends Omit<ComponentProps<typeof Primitive.Content>, 'title'> {
  title: string;
  /** Leaves the title to screen readers. The content then has no header and no close button. */
  bare?: boolean;
}

export function DialogContent({ title, bare = false, className, children, ...props }: DialogContentProps) {
  const previous = useRef<Element | null>(null);
  return (
    <Primitive.Portal>
      {/* As high as the content, so that one dialog can lie over another. */}
      <Primitive.Overlay className="fixed inset-0 z-50 bg-black/35 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <Primitive.Content
        data-slot="dialog"
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          previous.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          // Radix would look for the button that belongs to the dialog, but commands open these.
          event.preventDefault();
          // What closed the dialog may already have moved the focus, for example to a new message.
          if (document.activeElement !== document.body) return;
          if (previous.current instanceof HTMLElement) previous.current.focus({ preventScroll: true });
        }}
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[min(92vw,520px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border bg-popover shadow-2xl outline-none duration-150 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-98',
          className,
        )}
        {...props}
      >
        {bare ? (
          <Primitive.Title className="sr-only">{title}</Primitive.Title>
        ) : (
          <header className="flex h-12 shrink-0 items-center border-b px-4">
            <Primitive.Title className="text-sm font-semibold">{title}</Primitive.Title>
          </header>
        )}
        {children}
        {/* It comes last so the focus starts in the content. A tooltip on it would take the first press of Escape. */}
        {!bare && (
          <Primitive.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close" className="absolute top-2 right-2">
              <X aria-hidden />
            </Button>
          </Primitive.Close>
        )}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
