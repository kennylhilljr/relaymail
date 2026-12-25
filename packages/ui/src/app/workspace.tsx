import { useEffect } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { cn } from '../lib/cn';
import { ListPane } from '../list/list-pane';
import { PlanPanel } from '../plan/plan-panel';
import { Reader } from '../reader/reader';
import { Sidebar } from '../sidebar/sidebar';
import { useIsNarrow } from '../state/layout';
import { updateSettings, useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { TopBar } from './top-bar';

function SplitPanes({ orientation }: { orientation: 'horizontal' | 'vertical' }) {
  const isSideBySide = orientation === 'horizontal';
  const layout = useDefaultLayout({ id: `relaymail.panes.${orientation}`, storage: localStorage });
  return (
    <Group orientation={orientation} {...layout}>
      <Panel id="list" defaultSize={isSideBySide ? '40%' : '45%'} minSize={isSideBySide ? 280 : 160}>
        <ListPane wide={!isSideBySide} />
      </Panel>
      <Separator
        className={cn(
          'relative bg-border transition-colors outline-none hover:bg-ring focus-visible:bg-ring data-[separator=active]:bg-primary',
          isSideBySide ? 'w-px' : 'h-px',
        )}
      />
      <Panel id="reader" minSize={isSideBySide ? 320 : 180}>
        <Reader showBack={false} />
      </Panel>
    </Group>
  );
}

export function Workspace() {
  const readingPane = useSettings((settings) => settings.readingPane);
  const sidebarOpen = useSettings((settings) => settings.sidebarOpen);
  const planOpen = useSettings((settings) => settings.planOpen);
  const isReading = useUi((ui) => ui.reading);
  const sidebarOver = useUi((ui) => ui.sidebarOver);
  const isNarrow = useIsNarrow();
  useEffect(() => {
    // The calendar would cover the mail, so it stays closed until the user asks for it again.
    if (isNarrow) updateSettings({ planOpen: false });
    else useUi.setState({ sidebarOver: false });
  }, [isNarrow]);

  let panes;
  if (readingPane === 'off' || isNarrow) {
    panes = isReading ? <Reader showBack /> : <ListPane wide={!isNarrow} />;
  } else {
    const orientation = readingPane === 'right' ? 'horizontal' : 'vertical';
    panes = <SplitPanes key={orientation} orientation={orientation} />;
  }
  return (
    <div className="relative flex h-dvh">
      <Sidebar iconOnly={isNarrow ? !sidebarOver : !sidebarOpen} isOver={isNarrow && sidebarOver} />
      <div className="flex min-w-0 flex-1 flex-col bg-background">
        <TopBar />
        <div className="relative flex min-h-0 flex-1">
          <main className="min-w-0 flex-1">{panes}</main>
          {planOpen && <PlanPanel className={isNarrow ? 'absolute inset-y-0 right-0 z-20 shadow-2xl' : ''} />}
        </div>
      </div>
    </div>
  );
}
