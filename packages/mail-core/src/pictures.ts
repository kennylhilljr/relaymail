import { decodeEntities, percentDecode } from './text';

const TYPE = /^image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/i;
const NAME = /^[^.]*$|\.(?:png|jpe?g|jfif|gif|webp|avif|bmp|svg)$/i;

/**
 * Whether the app can show a file in the text of a message. SVG can't run scripts there. The name counts as well,
 * because the sender chooses the type, and a program that calls itself a picture has to be listed like any other file.
 */
export const isPicture = (mimeType: string, name = ''): boolean => TYPE.test(mimeType) && NAME.test(name);

const ADDRESS = /\bsrc\s*=\s*(?:"\s*cid:([^"]*)|'\s*cid:([^']*)|cid:([^\s>]*))/gi;

/** The content ids of the pictures that came with a message and show in its text. */
export function picturesIn(html: string): ReadonlySet<string> {
  const addresses = [...html.matchAll(ADDRESS)].map(
    ([, double, single, bare]) => double ?? single ?? bare ?? '',
  );
  return new Set(addresses.map((address) => percentDecode(decodeEntities(address).trim())));
}
