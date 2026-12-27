/** Turns the URL-safe base64 that Gmail sends into the usual kind. */
export function toPlainBase64(text: string): string {
  return text.replaceAll('-', '+').replaceAll('_', '/');
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(toPlainBase64(text));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function toBase64(bytes: Uint8Array): string {
  // In pieces, because a function takes only so many arguments.
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}
