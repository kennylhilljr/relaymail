import type { ReactNode } from 'react';

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-6 last:mb-0">
      {title && <h3 className="mb-1 font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

interface SettingsRowProps {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}

/** One setting: what it does on the left, its control on the right. */
export function SettingsRow({ label, hint, children }: SettingsRowProps) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 border-b py-2.5 last:border-0">
      <div className="min-w-0">
        <div className="font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-pretty text-muted-foreground">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
