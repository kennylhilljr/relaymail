import { htmlToText, isPicture, type Attachment } from '@relaymail/mail-core';
import { useQuery } from '@tanstack/react-query';
import { Image } from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import type { EditorView } from '@tiptap/pm/view';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
  type NodeViewProps,
} from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { eventKey } from '../lib/keys';
import { useUi } from '../state/ui';

/** A picture in the text. Its bytes are stored next to the draft, and the text only has its cid: address. */
function InlineImage({ node }: NodeViewProps) {
  const { engine } = useRuntime();
  const source = String(node.attrs.src ?? '');
  const id = source.startsWith('cid:') ? source.slice(4) : null;
  const type = useUi(
    ({ composers }) =>
      composers.flatMap(({ draft }) => draft.attachments).find((file) => file.contentId === id)?.mimeType,
  );
  const { data } = useQuery({
    queryKey: ['blobs', id],
    enabled: id !== null,
    queryFn: async () => (await engine.store.blobs.get(id ?? ''))?.base64 ?? null,
  });
  const stored = data ? `data:${type ?? 'image/png'};base64,${data}` : undefined;
  return (
    <NodeViewWrapper as="span" className="inline-block max-w-full align-bottom">
      <img src={id === null ? source : stored} alt={String(node.attrs.alt ?? '')} />
    </NodeViewWrapper>
  );
}

const createExtensions = (placeholder: string) => [
  StarterKit.configure({ link: { openOnClick: false, defaultProtocol: 'https' } }),
  Placeholder.configure({ placeholder }),
  Image.extend({ addNodeView: () => ReactNodeViewRenderer(InlineImage) }).configure({ inline: true }),
];

/** Puts pictures that belong to the draft at the cursor. The other files are only attached to it. */
export function insertImages(view: EditorView, files: readonly Attachment[]): void {
  const { image } = view.state.schema.nodes;
  for (const { contentId, name } of files) {
    if (contentId === null) continue;
    const node = image?.create({ src: `cid:${contentId}`, alt: name });
    if (node) view.dispatch(view.state.tr.replaceSelectionWith(node, false).scrollIntoView());
  }
}

interface MailEditorOptions {
  /** What the editor starts with. */
  html: string;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  onChange: (html: string) => void;
  /** Stores pasted pictures. Without it, pasting a picture does nothing. */
  addImages?: (files: File[]) => Promise<Attachment[]>;
  /** The editor starts over with `html` when this changes. */
  resetKey?: string;
}

export function useMailEditor(options: MailEditorOptions): Editor {
  const { html, label, placeholder, autoFocus = false, onChange, addImages, resetKey } = options;
  const [extensions] = useState(() => createExtensions(placeholder));
  return useEditor(
    {
      extensions,
      content: html,
      autofocus: autoFocus ? 'start' : false,
      shouldRerenderOnTransaction: false,
      onUpdate: ({ editor }) => onChange(editor.getHTML()),
      editorProps: {
        attributes: {
          class: 'mail-editor min-h-full',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': label,
        },
        // The editor would keep these two for itself. They save and send the message.
        handleDOMEvents: {
          keydown: (_view, event) => event.key === 'Escape' || eventKey(event) === 'mod+Enter',
        },
        handlePaste(view, event) {
          const clipboard = event.clipboardData;
          const images = [...(clipboard?.files ?? [])].filter(({ type }) => isPicture(type));
          // Office programs add a picture of the text they copy. The text is what people want.
          const text = htmlToText(clipboard?.getData('text/html') ?? '') || clipboard?.getData('text/plain');
          if (images.length === 0 || text || !addImages) return false;
          void addImages(images).then((files) => insertImages(view, files));
          return true;
        },
        // Dropped files become attachments, which the composer around the editor takes care of.
        handleDrop: (_view, event) => (event.dataTransfer?.files.length ?? 0) > 0,
      },
    },
    [resetKey],
  );
}
