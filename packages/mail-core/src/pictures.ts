import { decodeEntities, percentDecode } from './text';

const TYPE = /^image\/(?:png|jpe?g|gif|webp|avif|bmp)$/i;
const NAME = /^[^.]*$|\.(?:png|jpe?g|jfif|gif|webp|avif|bmp)$/i;

/**
 * Whether the app shows a file in the text of a message. The name counts as well, because the sender chooses the type,
 * and a program that calls itself a picture has to be listed like any other file. SVG is listed too: it can hold
 * scripts, which run once somebody opens the file.
 */
export const isPicture = (mimeType: string, name = ''): boolean => TYPE.test(mimeType) && NAME.test(name);

const ADDRESS = /\bsrc\s*=\s*(?:"\s*cid:([^"]*)|'\s*cid:([^']*)|cid:([^\s>]*))/gi;

/** The content ids of the pictures that came with a message and show in its text. */
export function picturesIn(html: string): Set<string> {
  const addresses = [...html.matchAll(ADDRESS)].map(
    ([, double, single, bare]) => double ?? single ?? bare ?? '',
  );
  return new Set(addresses.map((address) => percentDecode(decodeEntities(address).trim())));
}
