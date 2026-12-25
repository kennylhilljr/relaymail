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

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (!code.startsWith('#')) return ENTITIES.get(code) ?? ENTITIES.get(code.toLowerCase()) ?? match;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });
}

/** Comments, and tags with content that a browser doesn't show. */
const HIDDEN = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(style|script|title)\b[\s\S]*?(?=<\/\1\b|$)/gi;

/**
 * Plain text for search, previews and prompts. This is not a sanitizer: never render its input.
 * What is never closed runs to the end, as in a browser. A pattern that gave up there instead would search the
 * rest of the message again for every such tag, and one message full of them could keep the server busy for minutes.
 */
export function htmlToText(html: string): string {
  const text = html
    .replace(HIDDEN, '')
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*(?:>|$)/gi, '\n- ')
    .replace(/<br\b[^>]*(?:>|$)/gi, '\n')
    .replace(/<\/(p|h[1-6]|ul|ol|table|blockquote)\s*>/gi, '\n\n')
    .replace(/<\/(div|tr)\s*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<[a-z!/?][^>]*(?:>|$)/gi, '');
  return decodeEntities(text)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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

const QUOTE_START =
  /^(?:>.*|On [\s\S]{5,200}?\bwrote:|-{2,} ?(?:Original|Forwarded) message ?-{2,}|From: .+\n(?:Sent|Date): .+)$/im;

/** Drops the history that mail programs paste under a reply. */
export function withoutQuotedReply(text: string): string {
  const start = text.search(QUOTE_START);
  return start > 0 ? text.slice(0, start).trimEnd() : text;
}
