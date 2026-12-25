import { useEffect, useRef } from 'react';
import { useRuntime } from '../app/runtime-context';
import { cn } from '../lib/cn';
import { useFrameHeights } from '../state/frame-heights';

/** No scripts. "Same origin" only lets this page measure the frame and hear clicks and key presses in it. */
const SANDBOX = 'allow-same-origin allow-popups allow-popups-to-escape-sandbox';
const MAX_HEIGHT = 30_000;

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
  const height = useFrameHeights((heights) => heights[id]) ?? 160;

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
        const content = Math.ceil(root.getBoundingClientRect().height);
        useFrameHeights.setState({ [id]: Math.min(content + scrollbar, MAX_HEIGHT) });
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
