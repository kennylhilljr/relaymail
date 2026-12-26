import { limitsIn, ModelLimitsSchema, type ModelLimits, type ModelRef } from '@relaymail/ai-core';
import { SlidersHorizontal } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { modelName } from '../ai/models';
import { useRuntime } from '../app/runtime-context';
import { Field } from '../components/field';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Input } from '../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { useAiState } from '../state/ai';

const { numCtx: CONTEXT, maxEmailTokens: MAIL } = ModelLimitsSchema.shape;

interface LimitsFormProps {
  model: ModelRef;
  initial: ModelLimits;
  /** The most context that the model was made for, as far as Ollama says so. */
  longest: number | null;
  onDone: () => void;
}

function LimitsForm({ model, initial, longest, onDone }: LimitsFormProps) {
  const { actions } = useRuntime();
  const [numCtx, setNumCtx] = useState(initial.numCtx);
  const [maxEmailTokens, setMaxEmailTokens] = useState(initial.maxEmailTokens);
  const { minValue: minContext, maxValue: maxContext } = CONTEXT.unwrap();
  const save = (limits: ModelLimits | null) => {
    actions.setLimits(model, limits);
    onDone();
  };
  return (
    <form
      aria-label={`Limits of ${modelName(model.model)}`}
      className="space-y-3"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save({ numCtx, maxEmailTokens });
      }}
    >
      {numCtx !== null && (
        <div>
          <Field label="Context window (num_ctx), in tokens">
            <Input
              type="number"
              required
              min={minContext ?? undefined}
              max={longest ?? maxContext ?? undefined}
              value={numCtx || ''}
              onChange={({ target }) => setNumCtx(target.valueAsNumber || 0)}
            />
          </Field>
          <p className="mt-1 text-xs text-pretty text-muted-foreground">
            How much the model can keep in mind. A larger window needs more memory.
            {longest !== null && ` This model can use up to ${longest.toLocaleString()}.`}
          </p>
        </div>
      )}
      <div>
        <Field label="Most mail in one request, in tokens">
          <Input
            type="number"
            required
            min={MAIL.minValue ?? undefined}
            max={MAIL.maxValue ?? undefined}
            value={maxEmailTokens || ''}
            onChange={({ target }) => setMaxEmailTokens(target.valueAsNumber || 0)}
          />
        </Field>
        <p className="mt-1 text-xs text-pretty text-muted-foreground">
          A token is about four letters. Old quotes are left out first, then the oldest messages.
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm">
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={() => save(null)}>
          Use defaults
        </Button>
      </div>
    </form>
  );
}

/** How much mail a model gets at once. */
export function LimitsButton({ model }: { model: ModelRef }) {
  const state = useAiState();
  const [isOpen, setIsOpen] = useState(false);
  const installed = state.ollamaModels?.find(
    ({ name }) => model.provider === 'ollama' && name === model.model,
  );
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <IconButton size="icon-sm" label={`Limits of ${modelName(model.model)}`}>
          <SlidersHorizontal />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end">
        <LimitsForm
          model={model}
          initial={limitsIn(state, model)}
          longest={installed?.contextLength ?? null}
          onDone={() => setIsOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
