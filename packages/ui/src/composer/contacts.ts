import type { Address, Thread } from '@relaymail/mail-core';

/** Nobody writes to these. */
const MACHINES = /^(?:(?:no|do-?not)[-_.]?reply|notifications?|mailer-daemon|postmaster)\b/i;

/** Everyone the user has mail with. People they wrote to come first, then the most frequent. */
export function listContacts(threads: readonly Thread[], mine: ReadonlySet<string>): Address[] {
  const found = new Map<string, { address: Address; weight: number }>();
  for (const { participants, recipients } of threads) {
    const weight = participants.some(({ email }) => mine.has(email.toLowerCase())) ? 10 : 1;
    for (const address of [...participants, ...recipients]) {
      const key = address.email.toLowerCase();
      if (mine.has(key) || MACHINES.test(key)) continue;
      const known = found.get(key);
      if (!known) {
        found.set(key, { address, weight });
        continue;
      }
      known.weight += weight;
      // The first one may have come without a name.
      if (known.address.name === '') known.address = address;
    }
  }
  return [...found.values()].sort((a, b) => b.weight - a.weight).map(({ address }) => address);
}

/** The best contacts with a word in their name or address that starts with `text`. */
export function matchContacts(
  contacts: readonly Address[],
  text: string,
  taken: ReadonlySet<string>,
  limit = 6,
): Address[] {
  const wanted = text.trim().toLowerCase();
  const matches: Address[] = [];
  if (wanted === '') return matches;
  for (const contact of contacts) {
    const words = ` ${contact.name} ${contact.email}`.toLowerCase();
    if (taken.has(contact.email.toLowerCase()) || !words.includes(` ${wanted}`)) continue;
    matches.push(contact);
    if (matches.length === limit) break;
  }
  return matches;
}
