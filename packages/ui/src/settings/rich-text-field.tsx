import { EditorContent } from '@tiptap/react';
import { FormatBar } from '../composer/format-bar';
import { useMailEditor } from '../composer/mail-editor';

interface RichTextFieldProps {
  label: string;
  placeholder: string;
  /** What it starts with. Later changes to this are ignored. */
  html: string;
  onChange: (html: string) => void;
}

/** A small editor for signatures and templates. */
export function RichTextField({ label, placeholder, html, onChange }: RichTextFieldProps) {
  const editor = useMailEditor({ html, label, placeholder, onChange });
  return (
    <div className="rounded-md border border-input bg-card">
      <div className="border-b px-1 py-0.5">
        <FormatBar editor={editor} />
      </div>
      <EditorContent editor={editor} className="max-h-48 min-h-20 overflow-y-auto px-3 py-2" />
    </div>
  );
}
