import type { Platform } from '@relaymail/platform';
import { QueryClientProvider } from '@tanstack/react-query';
import { Suspense, use, useEffect } from 'react';
import { toast, Toaster } from 'sonner';
import { ConsentDialog } from '../ai/consent-dialog';
import { CommandDialog } from '../commands/command-dialog';
import { ShortcutsDialog } from '../commands/shortcuts-dialog';
import { TooltipProvider } from '../components/ui/tooltip';
import { ComposerDock } from '../composer/composer-dock';
import { SettingsDialog } from '../settings/settings-dialog';
import { useSettings } from '../state/settings';
import { applyTheme, useIsDark } from '../state/theme';
import { useUi } from '../state/ui';
import { ErrorBoundary } from './error-boundary';
import { getRuntime, type Runtime } from './runtime';
import { RuntimeContext } from './runtime-context';
import { Workspace } from './workspace';

/** Without this, a file dropped next to the composer would replace the whole app. */
function ignoreFile(event: DragEvent): void {
  if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'none';
}

/** Connects the window and the host to the app. */
function useHost({ platform, actions, onKeyDown }: Runtime): void {
  const theme = useSettings((settings) => settings.theme);
  const quickCompose = useSettings((settings) => settings.quickCompose);

  useEffect(() => {
    applyTheme(theme);
    void platform.setTheme?.(theme === 'system' ? null : theme);
  }, [platform, theme]);

  useEffect(() => {
    platform.setQuickComposeShortcut?.(quickCompose).catch(() => {
      toast.error('The shortcut for writing from anywhere is taken. You can pick another one in Settings.');
    });
  }, [platform, quickCompose]);

  useEffect(
    () =>
      platform.onHostCommand((command) => {
        if (command === 'compose') actions.compose();
        else useUi.setState({ dialog: 'settings' });
      }),
    [platform, actions],
  );

  useEffect(() => void actions.finishSignIn(), [actions]);
  useEffect(() => actions.followOutbox(), [actions]);

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('dragover', ignoreFile);
    window.addEventListener('drop', ignoreFile);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('dragover', ignoreFile);
      window.removeEventListener('drop', ignoreFile);
    };
  }, [onKeyDown]);
}

function Main({ platform }: { platform: Platform }) {
  const runtime = use(getRuntime(platform));
  const isDark = useIsDark();
  useHost(runtime);
  return (
    <RuntimeContext value={runtime}>
      <QueryClientProvider client={runtime.queries}>
        <TooltipProvider>
          <Workspace />
          <ComposerDock />
          <CommandDialog />
          <ShortcutsDialog />
          <SettingsDialog />
          <ConsentDialog />
          <Toaster theme={isDark ? 'dark' : 'light'} position="bottom-left" />
        </TooltipProvider>
      </QueryClientProvider>
    </RuntimeContext>
  );
}

function Loading() {
  return (
    <div role="status" className="grid h-dvh place-items-center bg-background">
      {/* Most starts are over before this would show. */}
      <p className="animate-in text-muted-foreground delay-500 duration-300 fade-in fill-mode-backwards">
        Opening your mail…
      </p>
    </div>
  );
}

export function App({ platform }: { platform: Platform }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<Loading />}>
        <Main platform={platform} />
      </Suspense>
    </ErrorBoundary>
  );
}
