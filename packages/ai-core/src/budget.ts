import { newTexts, type MailText, type Message } from '@relaymail/mail-core';
import type { AiSettings, ModelLimits, ModelRef } from './schemas';

/** Fits the memory of a 16 GB Mac with a mid-sized model, and most conversations. */
const OLLAMA_LIMITS: ModelLimits = { numCtx: 8192, maxEmailTokens: 6000 };
const CLOUD_LIMITS: ModelLimits = { numCtx: null, maxEmailTokens: 60_000 };

/** What the user set for a model, or the defaults. `longest` is the most context an installed model can take. */
export function limitsFor(
  settings: AiSettings,
  { provider, model }: ModelRef,
  longest?: number,
): ModelLimits {
  const saved = settings.providers[provider].limits[model];
  const limits = saved ?? (provider === 'ollama' ? OLLAMA_LIMITS : CLOUD_LIMITS);
  if (limits.numCtx === null || longest === undefined) return limits;
  return { ...limits, numCtx: Math.min(limits.numCtx, longest) };
}

/** Tokens that stay free for the answer. A long summary needs about this many. */
const ANSWER = 1500;

/** How many tokens of mail go into a prompt whose other parts take `others`. */
export function roomForMail({ numCtx, maxEmailTokens }: ModelLimits, others: number): number {
  if (numCtx === null) return maxEmailTokens;
  const free = Math.max(0, numCtx - others);
  // In a small context the answer gets half of what is free, or no mail would fit.
  return Math.min(maxEmailTokens, Math.max(free - ANSWER, Math.floor(free / 2)));
}

/**
 * A rough count that errs on the high side for nearly all mail. English and its relatives have four or five letters
 * to a token. Digits, signs, line breaks and the letters of other scripts can take a token each, and characters as
 * rare as emojis up to four.
 */
export function estimateTokens(text: string): number {
  let letters = 0;
  let others = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 32 || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) letters += 1;
    else others += code > 0xffff ? 4 : 1;
  }
  return Math.ceil(letters / 3.5 + others);
}

/** Only tracking links get this long. They would fill the budget and mean nothing to a model. */
const LONG_LINK = /(https?:\/\/[\w.:@-]+)[/?#][\w.~:/?#[\]@!$&'()*+,;=%-]{100,}/gi;

/**
 * Prepares text from a message for a model. Characters that don't show on the screen are taken out, because a
 * sender can use them to write something that only the model would read. Half characters are replaced before that.
 * Some providers refuse them, and two halves could otherwise come together as an invisible character.
 */
export function cleanText(text: string): string {
  return (
    text
      .replace(/\p{Surrogate}/gu, '\u{fffd}')
      .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
      .replace(LONG_LINK, '$1/…')
      // Lines that are drawn with signs.
      .replace(/([^\p{L}\p{N}\s])\1{9,}/gu, '$1$1$1')
      // A number in square brackets refers to a message when a model writes it, so mail must not have any.
      .replace(/\[([\d, ]+)\]/g, '($1)')
      .replace(/[^\S\n]{2,}/g, ' ')
      .replace(/\n\s*\n/g, '\n\n')
      .trim()
  );
}

/**
 * Prepares what the user wrote, which they may have pasted from anywhere. Links stay whole here, and so do the
 * invisible characters that join letters and emojis.
 */
export function cleanOwnText(text: string): string {
  return text
    .replace(/\p{Surrogate}/gu, '\u{fffd}')
    .replace(/(?!\u{200c}|\u{200d}|\u{fe0e}|\u{fe0f})\p{Default_Ignorable_Code_Point}/gu, '')
    .trim();
}

/** The beginning of a text, as much of it as the budget allows. */
export function cutText(text: string, maxTokens: number): string {
  let short = text;
  for (let tokens = estimateTokens(short); tokens > maxTokens; tokens = estimateTokens(short)) {
    short = short.slice(0, Math.floor((short.length * maxTokens * 0.98) / tokens));
  }
  return short === text ? text : `${short.replace(/\p{Surrogate}$/u, '').trimEnd()} […]`.trim();
}

/** The part of a long text that is about the words. It starts at the paragraph, or at the sentence in a long one. */
export function excerpt(text: string, words: readonly string[], maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  let start = 0;
  let most = 0;
  for (const { 0: sentence, index } of text.matchAll(/[^\n.!?]+[\n.!?]*/g)) {
    const lower = sentence.toLowerCase();
    const found = words.filter((word) => lower.includes(word)).length;
    if (found > most) [start, most] = [index, found];
  }
  const gap = text.lastIndexOf('\n\n', start);
  const paragraph = gap === -1 ? 0 : gap + 2;
  if (start - paragraph < maxTokens) start = paragraph;
  return cutText(start > 0 ? `[…] ${text.slice(start).trimStart()}` : text, maxTokens);
}

/** What was left out to make mail fit, so that the user can be told. */
export interface Trimmed {
  /** How many messages are missing. */
  dropped: number;
  /** Part of a message is missing. */
  cut: boolean;
}

export interface Fitted {
  mail: MailText[];
  trimmed: Trimmed;
}

/** A shorter piece of a message than this is not worth its place. */
const SHORTEST = 200;

/**
 * Makes a conversation fit. The newest message is always in it, and older ones for as long as there is room.
 * `frameOf` counts the tokens that a prompt writes around a message.
 */
export function fitConversation(
  messages: readonly Message[],
  room: number,
  frameOf: (message: Message) => number,
): Fitted {
  const mail: MailText[] = [];
  let left = room;
  for (const [index, item] of [...newTexts(messages).entries()].reverse()) {
    const { message } = item;
    const text = cleanText(item.text);
    const space = left - frameOf(message);
    left = space - estimateTokens(text);
    if (left >= 0) {
      mail.unshift({ message, text });
      continue;
    }
    const cut = mail.length === 0 || space >= SHORTEST;
    if (cut) mail.unshift({ message, text: cutText(text, Math.max(0, space)) });
    return { mail, trimmed: { dropped: cut ? index : index + 1, cut } };
  }
  return { mail, trimmed: { dropped: 0, cut: false } };
}

/** The most tokens that each may have, so that all fit. The short ones leave what they don't need to the others. */
function fairShare(sizes: readonly number[], room: number): number {
  let left = room;
  for (const [index, size] of [...sizes].sort((a, b) => a - b).entries()) {
    const share = Math.floor(left / (sizes.length - index));
    if (size > share) return share;
    left -= size;
  }
  return room;
}

/** Makes separate messages fit, best first. Long ones are cut down to the part that is about the `words`. */
export function fitMessages(
  found: readonly MailText[],
  room: number,
  frameOf: (message: Message) => number,
  words: readonly string[] = [],
): Fitted {
  const chosen = found
    .slice(0, Math.max(1, Math.floor(room / SHORTEST)))
    .map(({ message, text }) => ({ message, text: cleanText(text) }));
  const frames = chosen.reduce((sum, { message }) => sum + frameOf(message), 0);
  const sizes = chosen.map(({ text }) => estimateTokens(text));
  const share = fairShare(sizes, Math.max(0, room - frames));
  return {
    mail: chosen.map(({ message, text }) => ({ message, text: excerpt(text, words, share) })),
    trimmed: { dropped: found.length - chosen.length, cut: sizes.some((size) => size > share) },
  };
}
