/** Reads a file as base64, without the "data:" prefix. */
export async function fileToBase64(file: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
  return url.slice(url.indexOf(',') + 1);
}

export function base64ToBlob(base64: string, type: string): Blob {
  return new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type });
}

/** Image types that are safe to show. SVG in an <img> can't run scripts. */
export function isImage(mimeType: string): boolean {
  return /^image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/i.test(mimeType);
}
