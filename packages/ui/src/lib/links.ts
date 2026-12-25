/**
 * Web and mail addresses in plain text. Strangers write that text, so the pattern has to be quick on all of it.
 * It looks for a mail address only where a word starts, and only as far as addresses may go.
 */
const LINK =
  /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]}']|(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+)/g;

/** Cuts a text at its links. Every second piece is one, because splitting on a group keeps the matches. */
export const splitLinks = (text: string): string[] => text.split(LINK);
