import { htmlToText, textToHtml } from '@relaymail/mail-core';
import { withoutSignature } from './new-draft';

const read = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;

/**
 * What the user wrote, as plain text for a model. A link with words of its own would lose its address in there, so the
 * address goes behind the words.
 */
export function textOfDraft(html: string, signature: string): string {
  const body = read(withoutSignature(html, signature));
  for (const link of body.querySelectorAll('a')) {
    const address = (link.getAttribute('href') ?? '').replace(/^mailto:/, '');
    const isShown = link.textContent.includes(address.replace(/^https?:\/\//, '').replace(/\/$/, ''));
    if (!isShown) link.append(` (${address})`);
  }
  return htmlToText(body.innerHTML).trim();
}

/** Puts a text in the place of what the user wrote. Pictures and the signature stay. */
export function withNewText(html: string, text: string, signature: string): string {
  const own = withoutSignature(html, signature);
  const pictures = [...read(own).querySelectorAll('img')].map((picture) => `<p>${picture.outerHTML}</p>`);
  return textToHtml(text) + pictures.join('') + (own === html ? '' : signature);
}
