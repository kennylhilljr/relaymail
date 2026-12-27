import type { CloudProviderId } from '@relaymail/ai-core';
import { useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent } from '../components/ui/dialog';
import { plural } from '../lib/format';
import { useAi, type ConsentRequest } from '../state/ai';
import { recipientName } from './badge';
import { modelName } from './models';

/** What each provider says about the data it gets, read on 2026-12-25. */
const POLICIES: Record<CloudProviderId, { text: string; link: string; url: string }> = {
  google: {
    text: 'On its unpaid plan, Google uses what you send to improve its products, and people may read it. On a paid plan, it says that it does not use your prompts for that.',
    link: 'Terms of the Gemini API',
    url: 'https://aistudio.google.com/docs/terms',
  },
  anthropic: {
    text: 'Anthropic says that it does not train its models on this by default.',
    link: 'How Anthropic uses data',
    url: 'https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training',
  },
  openai: {
    text: 'OpenAI says that it does not train its models on this unless you opt in. It can keep a copy for up to 30 days to look for abuse.',
    link: 'How OpenAI uses data',
    url: 'https://developers.openai.com/api/docs/guides/your-data',
  },
};

function wordsFor({ ref, recipient, prompt }: ConsentRequest) {
  const model = modelName(ref.model);
  const name = recipientName(recipient);
  if (prompt === null) {
    return {
      title: `Send all new mail to ${name}?`,
      what: `${model} would sort every new message from now on, also while you do something else. For that, the first part of each message leaves your computer and goes to ${name}.`,
      later: 'You can switch this off in Settings under Assistant.',
      yes: 'Agree',
    };
  }
  const { length } = prompt.messages;
  const goes = length === 1 ? 'It leaves your computer and goes' : 'They leave your computer and go';
  return {
    title: length === 0 ? `Send this text to ${name}?` : `Send mail to ${name}?`,
    what:
      length === 0
        ? `For this, ${model} gets the text below. It leaves your computer and goes to ${name}.`
        : `For this, ${model} gets ${plural(length, 'message')}. ${goes} to ${name}.`,
    later: `If you agree, RelayMail won’t ask again when you want something else from ${name}. You can take it back in Settings under AI models.`,
    yes: 'Agree and send',
  };
}

function Question({ request }: { request: ConsentRequest }) {
  const { platform } = useRuntime();
  const { ref, recipient, prompt, answer } = request;
  const { what, later, yes } = wordsFor(request);
  const policy = ref.provider === 'ollama' ? null : POLICIES[ref.provider];
  return (
    <div className="min-h-0 space-y-3 overflow-y-auto p-4 text-pretty">
      <p>{what}</p>
      {policy ? (
        <p>
          {policy.text}{' '}
          <button
            type="button"
            className="text-link hover:underline"
            onClick={() => void platform.openExternal(policy.url)}
          >
            {policy.link}
          </button>
        </p>
      ) : (
        <p>This model runs on {recipient}, which is outside your own network.</p>
      )}
      {prompt && (
        <div>
          <h3 className="mb-1 text-xs font-semibold text-muted-foreground">What is sent</h3>
          <pre
            role="region"
            aria-label="What is sent"
            tabIndex={0}
            className="max-h-56 overflow-y-auto rounded-md border bg-muted p-2.5 font-sans text-xs whitespace-pre-wrap wrap-anywhere select-text"
          >
            {prompt.instructions}
            {'\n\n'}
            {prompt.prompt}
          </pre>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{later}</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => answer(false)}>
          Cancel
        </Button>
        <Button onClick={() => answer(true)}>{yes}</Button>
      </div>
    </div>
  );
}

/** Asks before somebody outside gets mail for the first time. Closing it means no. */
export function ConsentDialog() {
  const request = useAi((ai) => ai.consent);
  // Remembered, so the contents stay while the dialog fades out.
  const [shown, setShown] = useState(request);
  if (request !== null && request !== shown) setShown(request);
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && request?.answer(false)}>
      {shown && (
        <DialogContent title={wordsFor(shown).title} className="w-[min(92vw,540px)]">
          <Question request={shown} />
        </DialogContent>
      )}
    </Dialog>
  );
}
