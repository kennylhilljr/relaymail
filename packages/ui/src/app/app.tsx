import type { Platform } from '@relaymail/platform';

export function App({ platform }: { platform: Platform }) {
  return (
    <main className="grid h-dvh place-items-center">
      <div className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight">RelayMail</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Running {platform.kind === 'macos' ? 'on your Mac' : 'in the browser'}
        </p>
      </div>
    </main>
  );
}
