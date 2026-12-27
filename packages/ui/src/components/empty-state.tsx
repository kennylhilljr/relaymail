import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
}

export function EmptyState({ icon: Icon, title, children }: EmptyStateProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1.5 p-8 text-center">
      <Icon className="mb-1 size-7 stroke-[1.5] text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium text-balance">{title}</p>
      {children && <div className="max-w-72 text-muted-foreground text-pretty">{children}</div>}
    </div>
  );
}
