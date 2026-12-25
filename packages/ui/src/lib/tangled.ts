/** Tags without an end, and those whose end may be left out. A new link ends the one before it. */
const LOOSE = new Set(
  (
    'a area base br col colgroup dd dt embed hr img input li link meta option p param source tbody td tfoot th ' +
    'thead tr track wbr'
  ).split(' '),
);
/** Tags that cost little, however much is in them. The letter h stands for all headings. */
const PLAIN = new Set(
  (
    'address article aside blockquote body caption center details div dl figcaption figure footer h head header ' +
    'html main nav ol pre section span style sub summary sup table title ul'
  ).split(' '),
);

/** Each limit keeps one way of being slow below two seconds or so. Real mail stays far away from them. */
const LIMITS = {
  tags: 100_000,
  comments: 10_000,
  /** In one tag. */
  attributes: 500,
  /** Plain tags that are open at once. Chromium goes through all of them for each new one. */
  plain: 2000,
  /**
   * All others that are open at once, and how many tags are inside them. Browsers open formatting again in every
   * block until it is closed, and the sanitizer makes a copy of what it finds in a tag it doesn't know.
   */
  costly: 300,
  insideCostly: 25_000,
};

const countAttributes = (text: string) =>
  text.length < LIMITS.attributes ? 0 : text.replace(/"[^"]*"|'[^']*'/g, '').split(/[\s/]+/).length;

/**
 * True for HTML that would freeze the page or crash it. Browsers repair whatever they get, and for some input that
 * takes them minutes: 10 KB of open <b> tags are enough for Chromium. Nothing can stop them once they have begun,
 * so this has to look at the text first. It is a rough count, which somebody who knows it can still get around.
 */
export function isTangled(html: string): boolean {
  let tags = 0;
  let comments = 0;
  let plain = 0;
  let costly = 0;
  let insideCostly = 0;
  for (const [, end, tag, attributes = ''] of html.matchAll(/<(?:!--|(\/?)([a-z]+)([^>]*))/gi)) {
    if (tag === undefined) {
      comments += 1;
    } else {
      const name = tag.toLowerCase();
      const step = end ? -1 : 1;
      tags += 1;
      if (PLAIN.has(name)) plain = Math.max(0, plain + step);
      else if (!LOOSE.has(name)) costly = Math.max(0, costly + step);
      insideCostly += costly;
    }
    if (
      tags > LIMITS.tags ||
      comments > LIMITS.comments ||
      plain > LIMITS.plain ||
      costly > LIMITS.costly ||
      insideCostly > LIMITS.insideCostly ||
      countAttributes(attributes) > LIMITS.attributes
    ) {
      return true;
    }
  }
  return false;
}
