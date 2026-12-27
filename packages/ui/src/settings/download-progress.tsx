import { modelName } from '../ai/models';
import { Button } from '../components/ui/button';
import { focusAround } from '../lib/focus';
import { useAi } from '../state/ai';

/** The model that Ollama is downloading now. */
export function DownloadProgress() {
  const download = useAi((ai) => ai.download);
  if (!download) return null;
  const { model, progress, stop } = download;
  const percent = progress.fraction === null ? null : Math.floor(progress.fraction * 100);
  return (
    <div className="my-2 flex items-center gap-4 rounded-md border px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-3 text-xs">
          <span className="truncate font-medium">Downloading {modelName(model)}</span>
          <span className="text-muted-foreground tabular-nums">
            {/* Ollama checks what it got before it can use it. */}
            {percent === null ? 'Starting…' : percent === 100 ? 'Checking…' : `${percent}%`}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={`Downloading ${modelName(model)}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-input"
        >
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent ?? 0}%` }} />
        </div>
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={({ currentTarget }) => {
          focusAround(currentTarget);
          stop();
        }}
      >
        Stop
      </Button>
    </div>
  );
}
