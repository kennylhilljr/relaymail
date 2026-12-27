import { displayName, htmlToText, type Draft } from '@relaymail/mail-core';
import { Paperclip, Pencil, Trash2 } from 'lucide-react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { EmptyState } from '../components/empty-state';
import { IconButton } from '../components/ui/icon-button';
import { formatPast } from '../lib/format';
import { useNow } from '../lib/use-now';

export function recipientNames({ to, cc, bcc }: Pick<Draft, 'to' | 'cc' | 'bcc'>): string {
  return [...to, ...cc, ...bcc].map(displayName).join(', ') || 'No recipient yet';
}

export function DraftList() {
  const { actions } = useRuntime();
  const now = useNow();
  const drafts = [...useCollection('drafts')].sort((a, b) => b.updatedAt - a.updatedAt);
  if (drafts.length === 0) {
    return (
      <EmptyState icon={Pencil} title="No drafts">
        What you write is saved here by itself until you send it.
      </EmptyState>
    );
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto">
      {drafts.map((draft) => (
        <li key={draft.id} className="group flex items-center border-b pr-2 hover:bg-muted">
          <button
            type="button"
            className="min-w-0 flex-1 px-4 py-2.5 text-left"
            onClick={() => actions.openDraft(draft, 'window')}
          >
            <span className="flex items-baseline gap-2">
              <span className="truncate">{recipientNames(draft)}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                {formatPast(draft.updatedAt, now)}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="truncate font-medium">{draft.subject || 'No subject'}</span>
              {draft.attachments.some(({ contentId }) => contentId === null) && (
                <Paperclip
                  className="ml-auto size-3.5 shrink-0 text-muted-foreground"
                  aria-label="Has attachments"
                />
              )}
            </span>
            <span className="block truncate text-muted-foreground">{htmlToText(draft.html)}</span>
          </button>
          <IconButton label="Delete draft" onClick={() => void actions.discardDraft(draft, 'window')}>
            <Trash2 />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}
