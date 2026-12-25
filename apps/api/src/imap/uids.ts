import { SyncExpiredError } from '@relaymail/mail-core';

/** Writes numbers the way IMAP does: 1:4,7. */
export function packUids(uids: Iterable<number>): string {
  const ranges: { start: number; end: number }[] = [];
  for (const uid of [...uids].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && uid === last.end + 1) last.end = uid;
    else ranges.push({ start: uid, end: uid });
  }
  return ranges.map(({ start, end }) => (start === end ? `${start}` : `${start}:${end}`)).join(',');
}

/** The text comes back from a page, so it may not decide how much memory this takes. */
const MOST = 100_000;

export function unpackUids(text: string): Set<number> {
  const uids = new Set<number>();
  for (const range of text ? text.split(',') : []) {
    const [start = NaN, end = start] = range.split(':').map(Number);
    if (!(end - start < MOST)) throw new SyncExpiredError();
    for (let uid = start; uid <= end; uid++) uids.add(uid);
    if (uids.size > MOST) throw new SyncExpiredError();
  }
  return uids;
}
