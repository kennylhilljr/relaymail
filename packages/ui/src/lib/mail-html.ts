import { htmlToText, textToHtml } from '@relaymail/mail-core';
import DOMPurify, { type Config } from 'dompurify';
import { isTangled } from './tangled';

/**
 * Message HTML comes from strangers. It is cleaned here and then shown in a frame that can't run scripts and
 * whose own policy stops the browser from loading anything the user hasn't allowed.
 */
const PURIFY: Config = {
  WHOLE_DOCUMENT: true,
  RETURN_DOM: true,
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'dialog',
    'audio',
    'video',
    'source',
    'track',
    'area',
  ],
  FORBID_ATTR: ['srcset', 'autofocus', 'contenteditable', 'tabindex', 'usemap', 'popover', 'accesskey'],
  ALLOW_DATA_ATTR: false,
};

const QUOTES = '.gmail_quote, .relaymail_quote, .moz-cite-prefix + blockquote, blockquote[type="cite"]';
/** Other blockquotes may only be indented, and then the sender wrote what is in them. */
const CITED = 'blockquote.gmail_quote, blockquote[type="cite"]';
const DESIGNED = 'style, table, center, font, [style], [bgcolor], [background], [color]';
const REMOTE_CSS = /url\(\s*(?:['"]\s*)?(?:https?:)?\/\//i;

const TANGLED_NOTICE =
  '<p><em>Only the text of this message is shown, because its design could freeze RelayMail.</em></p>';
const textOnly = (source: string) => textToHtml(htmlToText(source));

export interface CleanMail {
  /** The head and body of the message, ready for `frameDocument`. */
  styles: string;
  body: string;
  /** No design of its own, so it may take on the app's colors. */
  plain: boolean;
  /** Something would have to be loaded from the internet to show all of it. */
  hasRemote: boolean;
  /** Invisible images that only tell the sender you opened the message. They are always removed. */
  trackers: number;
}

function isTracker(image: HTMLImageElement): boolean {
  const { display, visibility } = image.style;
  if (display === 'none' || visibility === 'hidden') return true;
  const tiny = (value: string | null) => value !== null && value !== '' && parseFloat(value) <= 2;
  const width = image.getAttribute('width') ?? (image.style.width || null);
  const height = image.getAttribute('height') ?? (image.style.height || null);
  return (tiny(width) && (height === null || tiny(height))) || (tiny(height) && width === null);
}

/**
 * Lengths measured in window heights. The window is a frame that grows with its content, so content that grows
 * with the window would never stop.
 */
const WINDOW_UNITS = /(\d)[dsl]?v(?:h|b|min|max)\b/gi;

/** Decodes %20 and the like. Text that only looks encoded stays as it is. */
export function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Somebody who answers between the quoted parts, or below them, writes after the first one. */
function hasAnswers(body: HTMLElement, quote: Element): boolean {
  const below = body.ownerDocument.createRange();
  below.selectNodeContents(body);
  // Gmail puts the answers into the same box as the quotes.
  below.setStartAfter(quote.matches('blockquote') ? quote : (quote.querySelector('blockquote') ?? quote));
  const rest = below.cloneContents();
  for (const quoted of rest.querySelectorAll(CITED)) quoted.remove();
  const text = (rest.textContent ?? '').trim();
  // These begin a signature and what a mailing list adds.
  return text !== '' && !/^(?:--|_{5,})/.test(text);
}

/** Folds the history under a reply into <details>, which opens without any script. */
function foldQuote(body: HTMLElement): void {
  const quote = body.querySelector(QUOTES);
  if (!quote || hasAnswers(body, quote)) return;
  const isAll = (body.textContent ?? '').trim() === (quote.textContent ?? '').trim();
  if (isAll) return;
  const details = body.ownerDocument.createElement('details');
  const summary = body.ownerDocument.createElement('summary');
  summary.textContent = 'Earlier messages';
  quote.replaceWith(details);
  details.append(summary, quote);
}

/** The content id of a picture that came with the message. */
function contentIdOf(image: HTMLImageElement): string | null {
  const src = image.getAttribute('src')?.trim() ?? '';
  return /^cid:/i.test(src) ? decode(src.slice(4)) : null;
}

export function cleanMailHtml(
  source: string,
  options: { showRemote: boolean; inlineImages: ReadonlyMap<string, string>; isForward?: boolean },
): CleanMail {
  const html = isTangled(source) ? TANGLED_NOTICE + textOnly(source) : source;
  const root = DOMPurify.sanitize(html, { ...PURIFY, RETURN_DOM: true });
  const body = root?.querySelector('body');
  if (!root || !body)
    return { styles: '', body: '<body></body>', plain: true, hasRemote: false, trackers: 0 };
  let hasRemote = false;
  let trackers = 0;

  for (const image of root.querySelectorAll('img')) {
    const contentId = contentIdOf(image);
    if (contentId !== null) {
      const url = options.inlineImages.get(contentId);
      if (url) image.setAttribute('src', url);
      else image.removeAttribute('src');
    } else if (isTracker(image)) {
      image.remove();
      trackers += 1;
    } else if (!/^data:image\//i.test(image.getAttribute('src')?.trim() ?? '')) {
      hasRemote = true;
      if (!options.showRemote) image.removeAttribute('src');
    }
  }
  for (const link of root.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href')?.trim() ?? '';
    if (/^(?:https?:|mailto:|tel:)/i.test(href)) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
      // Shows where the link really goes, whatever its text says.
      link.setAttribute('title', href);
    } else {
      link.removeAttribute('href');
    }
  }
  const styles = [...root.querySelectorAll('style')];
  for (const style of styles) style.textContent = (style.textContent ?? '').replace(WINDOW_UNITS, '$1px');
  for (const element of root.querySelectorAll('[style]')) {
    const css = element.getAttribute('style') ?? '';
    if (css.search(WINDOW_UNITS) !== -1) element.setAttribute('style', css.replace(WINDOW_UNITS, '$1px'));
  }
  const css = [...styles.map((style) => style.textContent ?? ''), body.outerHTML].join(' ');
  if (REMOTE_CSS.test(css)) hasRemote = true;
  const plain = root.querySelector(DESIGNED) === null && !body.matches(DESIGNED);
  for (const style of styles) style.remove();
  if (!options.isForward) foldQuote(body);
  return {
    styles: styles.map((style) => style.outerHTML).join(''),
    body: body.outerHTML,
    plain,
    hasRemote,
    trackers,
  };
}

const NO_PICTURES: ReadonlyMap<string, string> = new Map();

/**
 * The original as it goes out in a reply or a forward: without its styles, and without tracking pixels, which would
 * report on the people who get it. Pictures that came with it stay only if `copies` has a new content id for them.
 */
export function quotableHtml(source: string, copies = NO_PICTURES): string {
  const root = DOMPurify.sanitize(isTangled(source) ? textOnly(source) : source, {
    ...PURIFY,
    WHOLE_DOCUMENT: false,
    RETURN_DOM: true,
    FORBID_TAGS: [...(PURIFY.FORBID_TAGS ?? []), 'style'],
  });
  if (!root) return '';
  for (const image of root.querySelectorAll('img')) {
    const contentId = contentIdOf(image);
    const copy = contentId === null ? undefined : copies.get(contentId);
    if (copy !== undefined) image.setAttribute('src', `cid:${copy}`);
    else if (contentId !== null || isTracker(image)) image.remove();
  }
  return root.innerHTML;
}

const FRAME_CSS = `
html { overflow: auto hidden; }
html, body { height: auto !important; min-height: 0 !important; background: transparent; }
body { margin: 0; color: light-dark(#1b1b1f, #f1f1f4); font: 14px/1.6 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; overflow-wrap: anywhere; }
body > :first-child { margin-top: 0; }
body > :last-child { margin-bottom: 0; }
a { color: light-dark(#b8330c, #ff9478); }
img { max-width: 100%; height: auto; }
img:not([src]) { min-height: 24px; outline: 1px dashed #9a9ba5; outline-offset: -1px; }
blockquote { margin: 8px 0; padding-left: 12px; border-left: 2px solid light-dark(#cdced6, #4b4b54); }
details > summary { width: fit-content; margin: 12px 0; cursor: default; color: light-dark(#5d5e67, #a6a7b1); }
`;

/** Asks the browser not to look up the servers behind links in advance, since that would tell the sender. */
const NO_LOOKUPS = '<meta http-equiv="x-dns-prefetch-control" content="off">';

export function frameDocument(mail: CleanMail, options: { dark: boolean; showRemote: boolean }): string {
  const images = options.showRemote ? "data: blob: 'self' https:" : 'data: blob:';
  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src ${images}`;
  // Designed mail expects a white page, also in dark mode.
  const scheme = options.dark && mail.plain ? 'dark' : 'light';
  return `<!doctype html><html lang="en" style="color-scheme: ${scheme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">${NO_LOOKUPS}<style>${FRAME_CSS}</style>${mail.styles}</head>${mail.body}</html>`;
}
