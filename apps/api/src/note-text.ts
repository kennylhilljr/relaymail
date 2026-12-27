/** The tags around the first line, which Notes shows larger. */
export type Heading = readonly [open: string, close: string];

export const TITLE: Heading = ['<h1>', '</h1>'];

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&nbsp;', ' '],
  ['&amp;', '&'],
]);

const LINE = /<div>(.*?)<\/div>\s*/gsy;
const HEADING =
  /^((?:<(?:h1|b|span(?: style="font-size: \d+px")?)>)+)([^<]*)(?:<br>)?((?:<\/(?:h1|b|span)>)+)(?:<br>)?$/;

/** The text of a line without formatting, or null when there is more to it. */
function plainLine(html: string): string | null {
  const text = html.replace(/<br>$/, '');
  if (text.includes('<')) return null;
  let isKnown = true;
  const plain = text.replace(/&[^;\s]*;?/g, (entity) => {
    const character = ENTITIES.get(entity);
    isKnown &&= character !== undefined;
    return character ?? '';
  });
  return isKnown ? plain.replaceAll('\xa0', ' ') : null;
}

/**
 * Reads a note that is nothing but lines of text under a title. Returns null for every other one: Notes takes a changed
 * note as a whole, so whatever this doesn't understand would be lost.
 */
export function parseNote(html: string): { text: string; heading: Heading } | null {
  const lines: string[] = [];
  let heading: Heading = ['', ''];
  LINE.lastIndex = 0;
  let end = 0;
  for (let match = LINE.exec(html); match; match = LINE.exec(html)) {
    end = LINE.lastIndex;
    let inner = match[1] ?? '';
    const [, open, title, close] = (lines.length === 0 && HEADING.exec(inner)) || [];
    if (open !== undefined && title !== undefined && close !== undefined) {
      heading = [open, close];
      inner = title;
    }
    const line = plainLine(inner);
    if (line === null) return null;
    lines.push(line);
  }
  return html.slice(end).trim() === '' ? { text: lines.join('\n'), heading } : null;
}

/** The other way around. HTML drops spaces that follow another one, unless they are written like this. */
export function writeNote(text: string, [open, close]: Heading): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return lines
    .map((line, index) => {
      const inner = line
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('\t', '    ')
        .replace(/^ | (?= )| $/g, '&nbsp;');
      if (inner === '') return '<div><br></div>';
      return index === 0 ? `<div>${open}${inner}${close}</div>` : `<div>${inner}</div>`;
    })
    .join('\n');
}
