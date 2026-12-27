import { useEditorState, type Editor } from '@tiptap/react';
import { Bold, Italic, Link, List, ListOrdered, TextQuote, Underline, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Input } from '../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';

interface Format {
  name: string;
  label: string;
  keys: string;
  icon: LucideIcon;
  toggle: (editor: Editor) => void;
}

const FORMATS: readonly Format[] = [
  {
    name: 'bold',
    label: 'Bold',
    keys: 'mod+b',
    icon: Bold,
    toggle: (editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    name: 'italic',
    label: 'Italic',
    keys: 'mod+i',
    icon: Italic,
    toggle: (editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    name: 'underline',
    label: 'Underline',
    keys: 'mod+u',
    icon: Underline,
    toggle: (editor) => editor.chain().focus().toggleUnderline().run(),
  },
  {
    name: 'bulletList',
    label: 'Bulleted list',
    keys: 'mod+shift+8',
    icon: List,
    toggle: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    name: 'orderedList',
    label: 'Numbered list',
    keys: 'mod+shift+7',
    icon: ListOrdered,
    toggle: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    name: 'blockquote',
    label: 'Quote',
    keys: 'mod+shift+b',
    icon: TextQuote,
    toggle: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
];

function LinkButton({ editor, isActive }: { editor: Editor; isActive: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const [address, setAddress] = useState('');

  const onOpenChange = (next: boolean) => {
    if (next) setAddress(String(editor.getAttributes('link').href ?? ''));
    setIsOpen(next);
  };
  const apply = (typed: string) => {
    const text = typed.trim();
    const href = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (text === '') chain.unsetLink().run();
    else if (editor.state.selection.empty && !isActive) {
      // There is nothing to turn into a link, so the address itself is written out.
      chain.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else chain.setLink({ href }).run();
    setIsOpen(false);
  };

  return (
    <Popover open={isOpen} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <IconButton label="Link" size="icon-sm" aria-pressed={isActive}>
          <Link />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
        <form
          className="flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            apply(address);
          }}
        >
          <Input
            aria-label="Web address"
            placeholder="example.com"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <Button type="submit">Apply</Button>
          {isActive && (
            <Button variant="outline" onClick={() => apply('')}>
              Remove
            </Button>
          )}
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function FormatBar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      [...FORMATS.map(({ name }) => name), 'link'].filter((name) => current.isActive(name)),
  });
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap">
      {FORMATS.map(({ name, label, keys, icon: Icon, toggle }) => (
        <IconButton
          key={name}
          label={label}
          keys={keys}
          side="top"
          size="icon-sm"
          aria-pressed={active.includes(name)}
          onClick={() => toggle(editor)}
        >
          <Icon />
        </IconButton>
      ))}
      <LinkButton editor={editor} isActive={active.includes('link')} />
    </div>
  );
}
