import { useEffect, useRef, useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { cn } from '../lib/cn';

/** No scripts. "Same origin" only lets this page measure the frame and hear clicks and key presses in it. */
const SANDBOX = 'allow-same-origin allow-popups allow-popups-to-escape-sandbox';
const MAX_HEIGHT = 30_000;
/** Measured before, so a message that is opened again takes its space right away. */
const heights = new Map<string, number>();

interface MailFrameProps {
  /** Remembers the height under this name. */
  id: string;
  title: string;
  /** A complete page from `frameDocument`. Give the component the same text as its React key. */
  source: string;
  className?: string | undefined;
}

/** Shows cleaned mail HTML at its full height, so the page around it does the scrolling. */
export function MailFrame({ id, title, source, className }: MailFrameProps) {
  const { actions, onKeyDown } = useRuntime();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(() => heights.get(id) ?? 160);

  useEffect(() => {
    let request = 0;
    let observer: ResizeObserver | undefined;
    const listeners = new AbortController();
    const connect = () => {
      const page = frame.current?.contentDocument;
      // The load event would wait for every picture, so this looks for the document itself.
      if (!page?.body || page.URL !== 'about:srcdoc' || page.readyState === 'loading') {
        request = requestAnimationFrame(connect);
        return;
      }
      const root = page.documentElement;
      observer = new ResizeObserver(() => {
        const scrollbar = (page.defaultView?.innerHeight ?? 0) - root.clientHeight;
        const next = Math.min(Math.ceil(root.getBoundingClientRect().height) + scrollbar, MAX_HEIGHT);
        heights.set(id, next);
        setHeight(next);
      });
      observer.observe(root);
      const { signal } = listeners;
      page.addEventListener('keydown', onKeyDown, { signal });
      page.addEventListener(
        'click',
        (event) => {
          const link = (event.target as Element).closest('a[href]');
          if (!link) return;
          event.preventDefault();
          actions.openLink(link.getAttribute('href') ?? '');
        },
        { signal },
      );
    };
    connect();
    return () => {
      cancelAnimationFrame(request);
      observer?.disconnect();
      listeners.abort();
    };
  }, [id, actions, onKeyDown]);

  return (
    <iframe
      ref={frame}
      title={title}
      sandbox={SANDBOX}
      srcDoc={source}
      style={{ height }}
      className={cn('block w-full', className)}
    />
  );
}
