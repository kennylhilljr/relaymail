import { newId, type Snippet } from '@relaymail/mail-core';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { offerUndo } from '../app/undo';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { RichTextField } from './rich-text-field';

function TemplateCard({ snippet }: { snippet: Snippet }) {
  const { engine } = useRuntime();
  const [name, setName] = useState(snippet.name);
  const [html, setHtml] = useState(snippet.html);
  const isChanged = name !== snippet.name || html !== snippet.html;
  const remove = async () => {
    await engine.remove('snippets', [snippet.id]);
    offerUndo('Template deleted', () => engine.save('snippets', [snippet]));
  };
  return (
    <li className="mb-4 rounded-lg border p-3">
      <Input
        aria-label="Template name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="mb-2 font-medium"
      />
      <RichTextField label={`Text of ${name}`} placeholder="Template text" html={html} onChange={setHtml} />
      <div className="mt-2 flex">
        <Button
          size="sm"
          disabled={!isChanged || name.trim() === ''}
          onClick={() => void engine.save('snippets', [{ id: snippet.id, name: name.trim(), html }])}
        >
          Save
        </Button>
        <Button size="sm" variant="destructive" className="ml-auto" onClick={() => void remove()}>
          Delete
        </Button>
      </div>
    </li>
  );
}

export function TemplatesPage() {
  const { engine } = useRuntime();
  const snippets = useCollection('snippets');
  return (
    <>
      <p className="mb-3 text-pretty text-muted-foreground">
        Text you write often. Insert it from the notes button in a message.
      </p>
      <ul>
        {snippets.map((snippet) => (
          <TemplateCard key={snippet.id} snippet={snippet} />
        ))}
      </ul>
      <Button
        variant="outline"
        onClick={() => void engine.save('snippets', [{ id: newId(), name: 'New template', html: '' }])}
      >
        <Plus aria-hidden /> New template
      </Button>
    </>
  );
}
