import { isForward, withoutQuotedReply, type Message } from '@relaymail/mail-core';
import { useRuntime } from '../app/runtime-context';
import { splitLinks } from '../lib/links';

/** Text with its addresses turned into links. */
function Linked({ text }: { text: string }) {
  const { actions } = useRuntime();
  return splitLinks(text).map((part, index) => {
    if (index % 2 === 0) return part;
    const address = /^https?:/.test(part) ? part : `mailto:${part}`;
    return (
      <a
        key={index}
        href={address}
        className="text-link underline underline-offset-2"
        onClick={(event) => {
          event.preventDefault();
          actions.openLink(address);
        }}
      >
        {part}
      </a>
    );
  });
}

export function TextBody({ message: { subject, text } }: { message: Message }) {
  const written = isForward(subject) ? text : withoutQuotedReply(text);
  const earlier = text.slice(written.length).trim();
  return (
    <div className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
      <Linked text={written} />
      {earlier && (
        <details className="mt-3">
          <summary className="w-fit text-muted-foreground hover:text-foreground">Earlier messages</summary>
          <div className="mt-2 border-l-2 border-input pl-3 text-muted-foreground">
            <Linked text={earlier} />
          </div>
        </details>
      )}
    </div>
  );
}
