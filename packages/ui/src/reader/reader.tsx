import { Mail, Mails } from 'lucide-react';
import { useThread } from '../app/queries';
import { EmptyState } from '../components/empty-state';
import { Kbd } from '../components/ui/kbd';
import { useUi } from '../state/ui';
import { Conversation } from './conversation';

/** The reading pane. `showBack` is for when it covers the list. */
export function Reader({ showBack }: { showBack: boolean }) {
  const thread = useThread(useUi((ui) => ui.activeId));
  const selected = useUi((ui) => ui.selectedIds.size);
  let content;
  if (selected > 1) {
    content = (
      <EmptyState icon={Mails} title={`${selected} conversations selected`}>
        The buttons above the list act on all of them.
      </EmptyState>
    );
  } else if (thread) {
    content = <Conversation key={thread.id} thread={thread} showBack={showBack} />;
  } else {
    content = (
      <EmptyState icon={Mail} title="No conversation open">
        <Kbd keys="j" /> and <Kbd keys="k" /> move through the list.
      </EmptyState>
    );
  }
  return (
    <section aria-label="Reading pane" className="h-full min-w-0 bg-background">
      {content}
    </section>
  );
}
