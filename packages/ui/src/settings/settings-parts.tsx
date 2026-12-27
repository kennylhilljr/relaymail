import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      {title && <h3 className="mb-1 font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

/** Something that keeps a page from working, above the settings it affects. */
export function SettingsNotice({ isError = false, children }: { isError?: boolean; children: ReactNode }) {
  return (
    <p
      role={isError ? 'alert' : 'status'}
      className={cn('my-2 rounded-md bg-muted px-3 py-2 text-pretty', isError && 'text-destructive')}
    >
      {children}
    </p>
  );
}

interface SettingsRowProps {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}

/** One setting: what it does on the left, its control on the right, or below when that is wide. */
export function SettingsRow({ label, hint, children }: SettingsRowProps) {
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-2 border-b py-2.5 last:border-0">
      <div className="min-w-48 flex-1">
        <div className="font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-pretty text-muted-foreground">{hint}</div>}
      </div>
      <div className="max-w-full shrink-0">{children}</div>
    </div>
  );
}
