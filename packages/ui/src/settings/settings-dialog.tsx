import { AtSign, Database, Mail, Palette, StickyNote, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog, DialogContent } from '../components/ui/dialog';
import { cn } from '../lib/cn';
import { useUi, type SettingsPage } from '../state/ui';
import { AccountsPage } from './accounts-page';
import { AppearancePage } from './appearance-page';
import { DataPage } from './data-page';
import { MailPage } from './mail-page';
import { TemplatesPage } from './templates-page';

const PAGES: Record<SettingsPage, { label: string; icon: LucideIcon; Page: () => ReactNode }> = {
  appearance: { label: 'Appearance', icon: Palette, Page: AppearancePage },
  mail: { label: 'Mail', icon: Mail, Page: MailPage },
  accounts: { label: 'Accounts', icon: AtSign, Page: AccountsPage },
  templates: { label: 'Templates', icon: StickyNote, Page: TemplatesPage },
  data: { label: 'Data', icon: Database, Page: DataPage },
};

export function SettingsDialog() {
  const isOpen = useUi((ui) => ui.dialog === 'settings');
  const current = useUi((ui) => ui.settingsPage);
  const { Page, label: title } = PAGES[current];
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && useUi.setState({ dialog: null })}>
      <DialogContent title="Settings" className="h-[min(85vh,620px)] w-[min(94vw,800px)]">
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Settings" className="w-44 shrink-0 border-r bg-muted p-2">
            {(Object.keys(PAGES) as SettingsPage[]).map((id) => {
              const { label, icon: Icon } = PAGES[id];
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={id === current ? 'page' : undefined}
                  onClick={() => useUi.setState({ settingsPage: id })}
                  className={cn(
                    'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-accent',
                    id === current && 'bg-accent font-semibold',
                  )}
                >
                  <Icon className="size-4 text-muted-foreground" aria-hidden />
                  {label}
                </button>
              );
            })}
          </nav>
          <div
            role="region"
            aria-label={title}
            tabIndex={0}
            className="min-w-0 flex-1 overflow-y-auto p-5 focus-visible:outline-offset-[-2px]"
          >
            <Page key={current} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
