import { Dialog, DialogContent } from '../components/ui/dialog';
import { Kbd } from '../components/ui/kbd';
import { useUi } from '../state/ui';
import { COMMAND_GROUPS, COMMANDS } from './commands';

export function ShortcutsDialog() {
  const isOpen = useUi((ui) => ui.dialog === 'shortcuts');
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && useUi.setState({ dialog: null })}>
      <DialogContent title="Keyboard shortcuts" className="w-[min(92vw,720px)]">
        <div className="overflow-y-auto p-5">
          <p className="mb-4 text-muted-foreground">Letters work whenever you aren’t typing.</p>
          <div className="gap-10 sm:columns-2">
            {COMMAND_GROUPS.map((group) => (
              <section key={group} className="mb-5 break-inside-avoid">
                <h3 className="mb-1 font-semibold">{group}</h3>
                <dl>
                  {COMMANDS.filter((command) => command.group === group && command.keys).map((command) => (
                    <div key={command.id} className="flex h-7 items-center justify-between gap-3">
                      <dt className="truncate">{command.title.replace('…', '')}</dt>
                      <dd className="flex shrink-0 gap-2 text-muted-foreground">
                        {command.keys?.map((keys) => (
                          <Kbd key={keys} keys={keys} />
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
