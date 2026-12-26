import { newId, type Account, type Draft } from '@relaymail/mail-core';
import { EditorContent, type Editor } from '@tiptap/react';
import {
  Ellipsis,
  ImagePlus,
  Maximize2,
  Minus,
  Paperclip,
  Sparkles,
  SquareArrowOutUpRight,
  StickyNote,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { WritingBar, WrittenText } from '../ai/writing-bar';
import { useAccounts, useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { IconButton } from '../components/ui/icon-button';
import { Select } from '../components/ui/input';
import { cn } from '../lib/cn';
import { formatSize, plural } from '../lib/format';
import { fileIcon } from '../reader/attachments';
import { HtmlPreview, useInlineImages } from '../reader/html-body';
import { closeJob, useWriting } from '../state/ai';
import { useUi, type OpenComposer } from '../state/ui';
import { textOfDraft } from './draft-text';
import { FormatBar } from './format-bar';
import { insertImages, useMailEditor } from './mail-editor';
import { withoutSignature } from './new-draft';
import { Recipients } from './recipients';
import { SendControls } from './send-controls';

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b px-4">
      <label htmlFor={htmlFor} className="w-9 shrink-0 whitespace-nowrap text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function Recipient({ draft, change }: { draft: Draft; change: (patch: Partial<Draft>) => void }) {
  const [hasCc, setHasCc] = useState(draft.cc.length > 0);
  const [hasBcc, setHasBcc] = useState(draft.bcc.length > 0);
  const more = 'h-6 rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground';
  return (
    <>
      <Recipients
        label="To"
        value={draft.to}
        onChange={(to) => change({ to })}
        autoFocus={draft.to.length === 0}
      >
        {!hasCc && (
          <button type="button" className={more} onClick={() => setHasCc(true)}>
            Cc
          </button>
        )}
        {!hasBcc && (
          <button type="button" className={more} onClick={() => setHasBcc(true)}>
            Bcc
          </button>
        )}
      </Recipients>
      {hasCc && (
        <Recipients
          label="Cc"
          value={draft.cc}
          onChange={(cc) => change({ cc })}
          autoFocus={draft.cc.length === 0}
        />
      )}
      {hasBcc && (
        <Recipients
          label="Bcc"
          value={draft.bcc}
          onChange={(bcc) => change({ bcc })}
          autoFocus={draft.bcc.length === 0}
        />
      )}
    </>
  );
}

function FileList({ draft, change }: { draft: Draft; change: (patch: Partial<Draft>) => void }) {
  const files = draft.attachments.filter(({ contentId }) => contentId === null);
  if (files.length === 0) return null;
  return (
    <ul
      aria-label="Attached files"
      className="flex max-h-28 shrink-0 flex-wrap gap-1.5 overflow-y-auto border-t px-4 py-2"
    >
      {files.map((file) => {
        const Icon = fileIcon(file);
        return (
          <li
            key={file.id}
            className="flex h-7 max-w-64 items-center gap-1.5 rounded-md border bg-card pr-1 pl-2 text-xs"
          >
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{file.name}</span>
            <span className="shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
            <button
              type="button"
              aria-label={`Remove ${file.name}`}
              onClick={() => change({ attachments: draft.attachments.filter(({ id }) => id !== file.id) })}
              className="grid size-5 shrink-0 place-items-center rounded-sm hover:bg-accent"
            >
              <X className="size-3" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function TemplateMenu({ editor, draft, signature }: { editor: Editor; draft: Draft; signature: string }) {
  const { engine } = useRuntime();
  const snippets = useCollection('snippets');
  const saveAsTemplate = async () => {
    const name = draft.subject.trim() || 'Untitled';
    await engine.save('snippets', [{ id: newId(), name, html: withoutSignature(draft.html, signature) }]);
    toast(`Saved as the template “${name}”`);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Templates" side="top" size="icon-sm">
          <StickyNote />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
        <DropdownMenuLabel>Insert a template</DropdownMenuLabel>
        {snippets.map((snippet) => (
          <DropdownMenuItem
            key={snippet.id}
            onSelect={() => editor.chain().focus().insertContent(snippet.html).run()}
          >
            <span className="max-w-60 truncate">{snippet.name}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void saveAsTemplate()}>
          Save this text as a template
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => useUi.setState({ dialog: 'settings', settingsPage: 'templates' })}>
          Edit templates…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function QuotedText({ draft, change }: { draft: Draft; change: (patch: Partial<Draft>) => void }) {
  const { engine } = useRuntime();
  const [isShown, setIsShown] = useState(false);
  const images = useInlineImages(draft, async ({ id }) => (await engine.store.blobs.get(id))?.base64 ?? '');
  const { quote } = draft;
  if (quote === null) return null;
  // They go out with the message, also those that its design hides.
  const pictures = draft.attachments.filter(
    ({ contentId }) => contentId !== null && quote.includes(`cid:${contentId}`),
  ).length;
  const label = pictures > 0 ? `Quoted text with ${plural(pictures, 'picture')}` : 'Quoted text';
  return (
    <div className="mt-3">
      <Button
        size="sm"
        variant="ghost"
        className="-ml-2 h-6"
        aria-expanded={isShown}
        onClick={() => setIsShown(!isShown)}
      >
        <Ellipsis aria-hidden />
        {isShown ? 'Hide quoted text' : label}
      </Button>
      {isShown && images && (
        <div className="mt-2">
          <HtmlPreview id={`quote-${draft.id}`} title="Quoted text" html={quote} images={images} />
          <Button size="sm" variant="outline" className="mt-2" onClick={() => change({ quote: null })}>
            Leave it out
          </Button>
        </div>
      )}
    </div>
  );
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/** Writes one message, in a window of its own or under the conversation it answers. */
export function Composer({ composer }: { composer: OpenComposer }) {
  const { draft, place, minimized, notice } = composer;
  const { id } = draft;
  const { actions } = useRuntime();
  const accounts = useAccounts();
  const [isOver, setIsOver] = useState(false);
  // An answer that moves into a window keeps the text that a model is writing for it.
  const [isWriting, setIsWriting] = useState(() => id in useWriting.getState());
  const files = useRef<HTMLInputElement>(null);
  const images = useRef<HTMLInputElement>(null);
  const isWindow = place === 'window';
  const signature = accounts.get(draft.accountId)?.signature ?? '';
  const title = draft.subject.trim() || (draft.threadId === null ? 'New message' : 'Reply');

  const change = (patch: Partial<Draft>) => actions.updateDraft(id, patch);
  const addImages = (picked: File[]) => actions.addFiles(id, picked, true);
  const editor = useMailEditor({
    html: draft.html,
    label: 'Message',
    placeholder: 'Write your message',
    autoFocus: draft.to.length > 0,
    onChange: (html) => change({ html }),
    addFiles: addImages,
    resetKey: draft.accountId,
  });

  const changeAccount = (account: Account) => {
    const text = withoutSignature(draft.html, signature);
    // A signature the user has edited stays as it is.
    const isOriginal = signature === '' || text !== draft.html;
    change({ accountId: account.id, html: isOriginal ? text + account.signature : draft.html });
  };
  /** Reads the chosen files and empties the field, so the same file can be picked again. */
  const take = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])];
    event.target.value = '';
    return picked;
  };
  const toggleWriting = () => {
    if (isWriting) closeJob(useWriting, id);
    // It starts from what is in the message, so without any text that is the place to go.
    else if (textOfDraft(draft.html, signature) === '') editor.commands.focus('start');
    setIsWriting(!isWriting);
  };
  const onDrop = (event: DragEvent) => {
    setIsOver(false);
    if (!hasFiles(event)) return;
    event.preventDefault();
    void actions.addFiles(id, [...event.dataTransfer.files], false);
  };

  return (
    <section
      aria-label={title}
      data-composer={id}
      data-shortcuts="off"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOver(false);
      }}
      onDrop={onDrop}
      className={cn(
        'flex flex-col border bg-background',
        isWindow
          ? 'pointer-events-auto w-140 max-w-[calc(100vw-2rem)] rounded-t-xl shadow-2xl'
          : 'rounded-xl shadow-xs',
        isWindow && (minimized ? 'w-64' : 'h-[min(35rem,calc(100dvh-5rem))]'),
        isOver && 'outline-2 outline-ring',
      )}
    >
      {isWindow && (
        <header className="flex h-10 shrink-0 items-center gap-0.5 rounded-t-xl border-b bg-muted pr-1.5 pl-4">
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left font-semibold"
            aria-expanded={!minimized}
            onClick={() => actions.patchComposer(id, { minimized: !minimized })}
          >
            {title}
          </button>
          <IconButton
            label={minimized ? 'Open' : 'Minimize'}
            side="top"
            size="icon-sm"
            onClick={() => actions.patchComposer(id, { minimized: !minimized })}
          >
            {minimized ? <Maximize2 className="size-3.5" /> : <Minus />}
          </IconButton>
          <IconButton
            label="Save and close"
            side="top"
            size="icon-sm"
            onClick={() => actions.closeComposer(id)}
          >
            <X />
          </IconButton>
        </header>
      )}
      <div className={cn('flex min-h-0 flex-1 flex-col', minimized && 'hidden')}>
        {isWindow && draft.threadId === null && accounts.size > 1 && (
          <Field label="From" htmlFor={`from-${id}`}>
            <Select
              id={`from-${id}`}
              className="[&>select]:h-6 [&>select]:border-transparent [&>select]:bg-transparent [&>select]:px-0 [&>select]:pr-6"
              value={draft.accountId}
              onChange={(event) => {
                const account = accounts.get(event.target.value);
                if (account) changeAccount(account);
              }}
            >
              {[...accounts.values()].map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} ({account.email})
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Recipient draft={draft} change={change} />
        {isWindow && (
          <div className="shrink-0 border-b px-4">
            <input
              aria-label="Subject"
              placeholder="Subject"
              value={draft.subject}
              onChange={(event) => change({ subject: event.target.value })}
              className="h-9 w-full bg-transparent font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground"
            />
          </div>
        )}
        <div className={cn('px-4 py-3', isWindow ? 'min-h-0 flex-1 overflow-y-auto' : 'min-h-36')}>
          <EditorContent editor={editor} />
          <WrittenText draftId={id} />
          <QuotedText draft={draft} change={change} />
        </div>
        <FileList draft={draft} change={change} />
        {notice && (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-2 border-t bg-destructive/8 px-4 py-1.5 text-destructive"
          >
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{notice.text}</span>
            {notice.canSendAnyway && (
              <Button size="sm" variant="outline" onClick={() => void actions.send(id, notice.sendAt)}>
                {notice.sendAt === undefined ? 'Send anyway' : 'Schedule anyway'}
              </Button>
            )}
          </div>
        )}
        {isWriting && (
          <WritingBar
            draft={draft}
            signature={signature}
            editor={editor}
            onClose={() => setIsWriting(false)}
          />
        )}
        <footer className="flex shrink-0 flex-wrap items-center gap-1 border-t px-3 py-2">
          <SendControls draftId={id} />
          <span className="ml-1.5" />
          <FormatBar editor={editor} />
          <span aria-hidden className="mx-1 h-4 w-px bg-border" />
          <div className="flex">
            <IconButton label="Attach files" side="top" size="icon-sm" onClick={() => files.current?.click()}>
              <Paperclip />
            </IconButton>
            <IconButton
              label="Insert a picture"
              side="top"
              size="icon-sm"
              onClick={() => images.current?.click()}
            >
              <ImagePlus />
            </IconButton>
            <TemplateMenu editor={editor} draft={draft} signature={signature} />
            <IconButton
              label="Write with AI"
              side="top"
              size="icon-sm"
              aria-expanded={isWriting}
              onClick={toggleWriting}
            >
              <Sparkles />
            </IconButton>
          </div>
          <div className="ml-auto flex">
            {!isWindow && (
              <IconButton
                label="Open in a window"
                side="top"
                size="icon-sm"
                onClick={() => actions.openDraft(draft, 'window')}
              >
                <SquareArrowOutUpRight />
              </IconButton>
            )}
            <IconButton
              label="Delete draft"
              side="top"
              size="icon-sm"
              onClick={() => void actions.discardDraft(draft, place)}
            >
              <Trash2 />
            </IconButton>
          </div>
        </footer>
        <input
          ref={files}
          type="file"
          multiple
          hidden
          aria-label="Files to attach"
          onChange={(event) => void actions.addFiles(id, take(event), false)}
        />
        <input
          ref={images}
          type="file"
          multiple
          hidden
          accept="image/*"
          aria-label="Pictures to insert"
          onChange={(event) => void addImages(take(event)).then((added) => insertImages(editor.view, added))}
        />
      </div>
    </section>
  );
}
