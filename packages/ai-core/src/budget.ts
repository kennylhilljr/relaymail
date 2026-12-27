import { newTexts, shortenQuotes, type MailText, type Message } from '@relaymail/mail-core';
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
export function excerpt(all: string, words: readonly string[], maxTokens: number): string {
  if (estimateTokens(all) <= maxTokens) return all;
  // An answer counts more than the quote above it, which may be all that has the words.
  const text = shortenQuotes(all);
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
 * Makes a conversation fit. Long quotes go first and then the oldest messages. The newest one is always in it.
 * `frameOf` counts the tokens that a prompt writes around a message.
 */
export function fitConversation(
  messages: readonly Message[],
  room: number,
  frameOf: (message: Message) => number,
): Fitted {
  const all = newTexts(messages).map(({ message, text }) => ({ message, text: cleanText(text) }));
  const size = all.reduce((sum, { message, text }) => sum + frameOf(message) + estimateTokens(text), 0);
  if (size <= room) return { mail: all, trimmed: { dropped: 0, cut: false } };

  const mail: MailText[] = [];
  let left = room;
  let cut = false;
  for (const { message, text } of [...all].reverse()) {
    const short = shortenQuotes(text);
    const needed = estimateTokens(short);
    const space = left - frameOf(message);
    if (space < Math.min(needed, SHORTEST) && mail.length > 0) break;
    const kept = cutText(short, Math.max(0, space));
    mail.unshift({ message, text: kept });
    cut ||= kept !== text;
    left = space - needed;
  }
  return { mail, trimmed: { dropped: all.length - mail.length, cut } };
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
  const chosen: MailText[] = [];
  const sizes: number[] = [];
  let frames = 0;
  let left = room;
  for (const { message, text: all } of found) {
    const text = cleanText(all);
    const size = estimateTokens(text);
    const frame = frameOf(message);
    left -= frame + Math.min(size, SHORTEST);
    if (left < 0 && chosen.length > 0) break;
    chosen.push({ message, text });
    sizes.push(size);
    frames += frame;
  }
  const share = fairShare(sizes, Math.max(0, room - frames));
  return {
    mail: chosen.map(({ message, text }) => ({ message, text: excerpt(text, words, share) })),
    trimmed: { dropped: found.length - chosen.length, cut: sizes.some((size) => size > share) },
  };
}
