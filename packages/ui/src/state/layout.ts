import { useMediaQuery } from '../lib/use-media-query';
import { updateSettings, useSettings } from './settings';
import { useUi } from './ui';

/** Two panes and a sidebar don't fit side by side below this. */
const NARROW = '(width < 900px)';

export const useIsNarrow = () => useMediaQuery(NARROW);

/** Whether the assistant or the plan has to lie over the mail, because next to it both would be too small. */
export function usePanelCovers(): boolean {
  const sidebar = useSettings(({ sidebarOpen }) => (sidebarOpen ? 232 : 56));
  const mail = useSettings(({ readingPane }) => (readingPane === 'right' ? 600 : 340));
  const panel = 320;
  return useMediaQuery(`(width < ${Math.max(900, sidebar + mail + panel)}px)`);
}

/** Whether an open conversation takes the place of the list. Otherwise both are on screen. */
export const readerCoversList = () =>
  useSettings.getState().readingPane === 'off' || matchMedia(NARROW).matches;

/** The assistant covers the plan, so it has to go first. */
export function showPlan(): void {
  useUi.setState({ assistantOpen: false });
  updateSettings({ planOpen: true });
}

export function togglePlan(): void {
  if (useUi.getState().assistantOpen) showPlan();
  else updateSettings({ planOpen: !useSettings.getState().planOpen });
}

export function toggleSidebar(): void {
  // A narrow window has no room for the whole sidebar, so there it opens over the mail.
  if (matchMedia(NARROW).matches) useUi.setState(({ sidebarOver }) => ({ sidebarOver: !sidebarOver }));
  else updateSettings({ sidebarOpen: !useSettings.getState().sidebarOpen });
}
