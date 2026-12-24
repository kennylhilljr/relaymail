const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  euro: '€',
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (match, code: string) => {
    if (!code.startsWith('#')) return NAMED_ENTITIES[code.toLowerCase()] ?? match;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
  });
}

/** Plain text for search, previews and prompts. This is not a sanitizer: never render its input. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/(p|h[1-6]|ul|ol|table|blockquote)\s*>/gi, '\n\n')
    .replace(/<\/(div|tr)\s*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' ')
    .replace(/<[^>]+>/g, '');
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
