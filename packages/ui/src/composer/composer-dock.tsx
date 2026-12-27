import { useUi } from '../state/ui';
import { Composer } from './composer';

/** Composers in a window of their own, side by side at the bottom of the screen. */
export function ComposerDock() {
  const composers = useUi((ui) => ui.composers);
  return (
    <div className="pointer-events-none fixed right-4 bottom-0 z-30 flex items-end gap-3">
      {composers
        .filter(({ place }) => place === 'window')
        .map((composer) => (
          <Composer key={composer.draft.id} composer={composer} />
        ))}
    </div>
  );
}
