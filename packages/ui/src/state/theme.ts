import { useMediaQuery } from '../lib/use-media-query';
import { useSettings, type Settings } from './settings';

/** Read by theme.js before the first paint, when the real settings are still loading. */
const THEME_KEY = 'relaymail.theme';

export function applyTheme(theme: Settings['theme']): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

export function useIsDark(): boolean {
  const theme = useSettings((settings) => settings.theme);
  const systemIsDark = useMediaQuery('(prefers-color-scheme: dark)');
  return theme === 'system' ? systemIsDark : theme === 'dark';
}
