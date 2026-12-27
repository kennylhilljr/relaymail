import type { RouteId } from '@relaymail/ai-core';
import {
  ListChecks,
  MessageCircleQuestionMark,
  MessageSquareReply,
  ScrollText,
  Sparkles,
  Tags,
  type LucideIcon,
} from 'lucide-react';
import { useRuntime } from '../app/runtime-context';
import { askAboutMail, keysOf } from '../commands/commands';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { IconButton } from '../components/ui/icon-button';
import { Kbd } from '../components/ui/kbd';
import { RouteBadge } from './badge';

interface EntryProps {
  icon: LucideIcon;
  label: string;
  route: RouteId;
  /** The command that does the same, for its shortcut. */
  command: string;
  onSelect: () => void;
}

function Entry({ icon: Icon, label, route, command, onSelect }: EntryProps) {
  const keys = keysOf(command);
  return (
    <DropdownMenuItem onSelect={onSelect}>
      <Icon /> {label}
      <span className="ml-auto flex items-center gap-2 pl-4 text-muted-foreground">
        <RouteBadge route={route} />
        {/* An empty place keeps the badges in line. */}
        {keys ? <Kbd keys={keys} /> : <span className="w-4.5" />}
      </span>
    </DropdownMenuItem>
  );
}

/** What a model can do with the open conversation, and where each of these would send it. */
export function AssistantMenu({ threadId }: { threadId: string }) {
  const { actions } = useRuntime();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton size="icon-sm" label="AI actions">
          <Sparkles />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          // The panel for questions takes the focus when it opens.
          if (document.activeElement?.id === 'assistant-question') event.preventDefault();
        }}
      >
        <Entry
          icon={ScrollText}
          label="Summarize"
          route="summary"
          command="summarize"
          onSelect={() => actions.openSummary(threadId)}
        />
        <Entry
          icon={ListChecks}
          label="Find action items"
          route="summary"
          command="action-items"
          onSelect={() => actions.openActionItems(threadId)}
        />
        <Entry
          icon={MessageSquareReply}
          label="Suggest replies"
          route="writing"
          command="suggest"
          onSelect={() => void actions.openSuggestions(threadId)}
        />
        <Entry
          icon={Tags}
          label="Sort with AI"
          route="triage"
          command="sort-ai"
          onSelect={() => void actions.sortWithAi([threadId])}
        />
        <DropdownMenuSeparator />
        <Entry
          icon={MessageCircleQuestionMark}
          label="Ask about your mail…"
          route="writing"
          command="ask"
          onSelect={askAboutMail}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
