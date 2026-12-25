import { useMediaQuery } from '../lib/use-media-query';
import { updateSettings, useSettings } from './settings';
import { useUi } from './ui';

/** Two panes and a sidebar don't fit side by side below this. */
const NARROW = '(width < 900px)';

export const useIsNarrow = () => useMediaQuery(NARROW);

/** Whether an open conversation takes the place of the list. Otherwise both are on screen. */
export const readerCoversList = () =>
  useSettings.getState().readingPane === 'off' || matchMedia(NARROW).matches;

export function toggleSidebar(): void {
  // A narrow window has no room for the whole sidebar, so there it opens over the mail.
  if (matchMedia(NARROW).matches) useUi.setState(({ sidebarOver }) => ({ sidebarOver: !sidebarOver }));
  else updateSettings({ sidebarOpen: !useSettings.getState().sidebarOpen });
}
