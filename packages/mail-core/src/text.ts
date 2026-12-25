/** HTML's names for the characters 160 to 255, in that order. */
const LATIN =
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute ' +
  'micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring ' +
  'AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml ' +
  'times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil ' +
  'egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ' +
  'ugrave uacute ucirc uuml yacute thorn yuml';

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ...LATIN.split(' ').map((name, index): [string, string] => [name, String.fromCharCode(160 + index)]),
  ...Object.entries({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    hellip: '…',
    ndash: '–',
    mdash: '—',
    lsquo: '‘',
    rsquo: '’',
    sbquo: '‚',
    ldquo: '“',
    rdquo: '”',
    bdquo: '„',
    bull: '•',
    euro: '€',
    trade: '™',
    // These only say where a word may be broken.
    shy: '',
    zwnj: '',
  }),
]);

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

const WINDOWS = new TextDecoder('windows-1252');

/** The character with this number, as browsers see it. */
function toCharacter(point: number): string {
  if (point >= 128 && point < 160) return WINDOWS.decode(Uint8Array.of(point));
  const isHalf = point >= 0xd800 && point < 0xe000;
  return point > 0 && point <= 0x10ffff && !isHalf ? String.fromCodePoint(point) : '\u{fffd}';
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (!code.startsWith('#')) return ENTITIES.get(code) ?? ENTITIES.get(code.toLowerCase()) ?? match;
    return toCharacter(/^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
  });
}

/** Decodes %20 and the like. Text that only looks encoded stays as it is. */
export function percentDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Comments, and tags with content that a browser doesn't show. */
const HIDDEN = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(style|script|title)\b[\s\S]*?(?=<\/\1\b|$)/gi;

/** The text of a part that has no quotes in it. */
function toLines(html: string): string {
  const text = html
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*(?:>|$)/gi, '\n- ')
    .replace(/<br\b[^>]*(?:>|$)/gi, '\n')
    .replace(/<\/(p|h[1-6]|ul|ol|table)\s*>/gi, '\n\n')
    .replace(/<\/t[dh]\s*>/gi, ' ')
    // Marks where a block begins or ends. That starts a new line, unless there is nothing on this one yet.
    .replace(/<\/?(p|h[1-6]|ul|ol|table|tr|div)\b[^>]*(?:>|$)/gi, '\r')
    .replace(/<[a-z!/?][^>]*(?:>|$)/gi, '');
  return decodeEntities(text)
    .replace(/[^\S\n\r]+/g, ' ')
    .replace(/(^|\n)(- )?[ \r]+/g, '$1$2')
    .replace(/[ \r]*\r[ \r]*/g, '\n')
    .replace(/ \n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Says that a block quotes somebody's mail. Without it the same tag may only indent something. */
const CITED = /gmail_quote|type=["']?cite/i;
/** Deeper quotes get no more marks, or a message that is nothing but quotes would become huge. */
const DEEPEST_QUOTE = 5;

/**
 * Plain text for search, previews and prompts, with ">" before the lines of quoted mail. This is not a sanitizer:
 * never render its input. What is never closed runs to the end, as in a browser. A pattern that gave up there
 * instead would search the rest of the message again for every such tag, and one message full of them could keep the
 * server busy for minutes.
 */
export function htmlToText(html: string): string {
  const parts: string[] = [];
  /** Says for every open blockquote whether it quotes mail. */
  const open: boolean[] = [];
  let depth = 0;
  for (const part of html.replace(HIDDEN, '').split(/(<\/?blockquote\b[^>]*(?:>|$))/i)) {
    if (/^<blockquote\b/i.test(part)) {
      const isCited = CITED.test(part);
      open.push(isCited);
      if (isCited) depth += 1;
    } else if (/^<\/blockquote\b/i.test(part)) {
      if (open.pop()) depth -= 1;
    } else {
      const text = toLines(part);
      const mark = '>'.repeat(Math.min(depth, DEEPEST_QUOTE));
      if (text) parts.push(mark ? text.replace(/^/gm, `${mark} `) : text);
    }
  }
  return parts.join('\n\n');
}

/** Turns typed text into paragraphs, bullet lists and links. */
export function textToHtml(text: string): string {
  const inline = (line: string) =>
    escapeHtml(line).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}">${url}</a>`);
  return text
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      const firstBullet = lines.findIndex((line) => line.startsWith('- '));
      if (firstBullet === -1) return `<p>${lines.map(inline).join('<br>')}</p>`;
      const intro = lines.slice(0, firstBullet);
      const items = lines.slice(firstBullet).map((line) => `<li>${inline(line.replace(/^- /, ''))}</li>`);
      return `${intro.length ? `<p>${intro.map(inline).join('<br>')}</p>` : ''}<ul>${items.join('')}</ul>`;
    })
    .join('');
}

/** What stands above a quote. It can go on in the next line, but not in one that starts all over or after a gap. */
const INTRO = String.raw`On (?:.|\n(?!\s*\n|On )){5,200}?\bwrote:`;
const QUOTE_START = new RegExp(
  String.raw`^(?:>.*|${INTRO}|-{2,} ?(?:Original|Forwarded) message ?-{2,}|From: .+\n(?:Sent|Date): .+)$`,
  'im',
);
/** Matches where a quote begins that has a mark before each line. */
const MARKED_QUOTE = new RegExp(String.raw`^(?:${INTRO}\s*)?(?=>)`, 'i');

/** The line above a signature or above what a mailing list adds. */
const FOOTER = /^(?:-- ?|_{5,}) *$/;

/** Somebody who answers between the quoted lines, or below them, writes after the first line that has a ">". */
function hasAnswers(history: string): boolean {
  const intro = MARKED_QUOTE.exec(history);
  // Without the marks nobody can tell the answers from the history.
  if (!intro) return false;
  for (const line of history.slice(intro[0].length).split('\n')) {
    if (FOOTER.test(line)) return false;
    if (line.trim() !== '' && !line.startsWith('>')) return true;
  }
  return false;
}

/** Drops the history that mail programs paste under a reply, unless there are answers in it. */
export function withoutQuotedReply(text: string): string {
  const start = text.search(QUOTE_START);
  if (start === -1 || hasAnswers(text.slice(start))) return text;
  return text.slice(0, start).trimEnd() || text;
}

/** How much of a quote it takes to see what the answer below it is about. */
const SHORT_QUOTE = 600;

/** The end of a quote, from the start of a line if one is near. */
function endOfQuote(quote: string): string {
  if (quote.length <= SHORT_QUOTE) return quote;
  const line = quote.indexOf('\n>', quote.length - SHORT_QUOTE);
  if (line !== -1) return `> […]${quote.slice(line)}`;
  return `> […] ${quote.slice(-SHORT_QUOTE).replace(/^\p{Surrogate}/u, '')}`;
}

/**
 * For a text that is too long. A quote with something below it keeps only its end, which is what the answer is about.
 * The last quote stays whole, because the end of the text can be cut instead.
 */
export function shortenQuotes(text: string): string {
  const parts: string[] = [];
  let quote: string[] = [];
  for (const line of text.split('\n')) {
    // Empty lines belong to the quote around them.
    if (line.startsWith('>') || (quote.length > 0 && line.trim() === '')) {
      quote.push(line);
      continue;
    }
    if (quote.length > 0) parts.push(endOfQuote(quote.join('\n')));
    quote = [];
    parts.push(line);
  }
  return [...parts, ...quote].join('\n');
}

/** At most this many characters of a text. Quotes make room for the answers below them before the end is cut. */
export function shorten(text: string, longest: number): string {
  return text.length > longest ? shortenQuotes(text).slice(0, longest) : text;
}

/** What the sender wrote, without the history and without the lines that it answers. */
export function ownWords(text: string): string {
  return withoutQuotedReply(text).replace(/^>.*$/gm, '').trim() || text;
}
