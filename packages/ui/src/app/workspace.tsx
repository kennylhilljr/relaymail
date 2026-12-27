import { useLayoutEffect } from 'react';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';
import { AssistantPanel } from '../ai/assistant-panel';
import { CalendarPage } from '../calendar/calendar-page';
import { cn } from '../lib/cn';
import { ListPane } from '../list/list-pane';
import { NotesPage } from '../notes/notes-page';
import { PlanPanel } from '../plan/plan-panel';
import { Reader } from '../reader/reader';
import { Sidebar } from '../sidebar/sidebar';
import { useIsNarrow, usePanelCovers } from '../state/layout';
import { updateSettings, useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { DemoBar } from './demo-bar';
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
  const assistantOpen = useUi((ui) => ui.assistantOpen);
  const isReading = useUi((ui) => ui.reading);
  const place = useUi((ui) => ui.view.kind);
  const sidebarOver = useUi((ui) => ui.sidebarOver);
  const isNarrow = useIsNarrow();
  const panelCovers = usePanelCovers();
  useLayoutEffect(() => {
    if (!isNarrow) useUi.setState({ sidebarOver: false });
  }, [isNarrow]);
  useLayoutEffect(() => {
    if (!panelCovers) return;
    // Both stay closed until the user asks for one again.
    updateSettings({ planOpen: false });
    useUi.setState({ assistantOpen: false });
  }, [panelCovers]);

  let panes;
  if (place === 'calendar') panes = <CalendarPage />;
  else if (place === 'notes') panes = <NotesPage />;
  else if (readingPane === 'off' || isNarrow) {
    panes = isReading ? <Reader showBack /> : <ListPane wide={!isNarrow} />;
  } else {
    const orientation = readingPane === 'right' ? 'horizontal' : 'vertical';
    panes = <SplitPanes key={orientation} orientation={orientation} />;
  }
  const panelStyle = panelCovers ? 'absolute inset-y-0 right-0 z-20 shadow-2xl' : '';
  return (
    <div className="relative flex h-dvh">
      <Sidebar iconOnly={isNarrow ? !sidebarOver : !sidebarOpen} isOver={isNarrow && sidebarOver} />
      <div className="flex min-w-0 flex-1 flex-col bg-background">
        <TopBar />
        <DemoBar />
        <div className="relative flex min-h-0 flex-1">
          <main className="min-w-0 flex-1">{panes}</main>
          {assistantOpen ? (
            <AssistantPanel className={panelStyle} />
          ) : (
            planOpen && <PlanPanel className={panelStyle} />
          )}
        </div>
      </div>
    </div>
  );
}
