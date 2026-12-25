import { byDate, withoutQuotedReply, type Message } from '@relaymail/mail-core';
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

/** Tokens for the rules, the user's own words and the answer, which share the context window with the mail. */
const RESERVED = 2000;

/** How many tokens of mail go into one prompt. */
export function roomForMail({ numCtx, maxEmailTokens }: ModelLimits): number {
  if (numCtx === null) return maxEmailTokens;
  return Math.min(maxEmailTokens, Math.max(numCtx - RESERVED, Math.floor(numCtx / 2)));
}

/**
 * A rough count that errs on the high side. Latin text has about four characters to a token, and other scripts
 * can need a token for every character.
 */
export function estimateTokens(text: string): number {
  let wide = 0;
  for (const char of text) if (char > '\u{24f}') wide += 1;
  return Math.ceil((text.length - wide) / 3.5 + wide);
}

/** Only tracking links get this long. They would fill the budget and mean nothing to a model. */
const LONG_LINK = /(https?:\/\/[^\s/?#]+)[/?#]\S{100,}/gi;

/**
 * Prepares text from a message for a model. Characters that don't show on the screen are taken out, because a
 * sender can use them to write something that only the model would read. Half characters are replaced, since some
 * providers refuse them.
 */
export function cleanText(text: string): string {
  return text
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\p{Surrogate}/gu, '\u{fffd}')
    .replace(LONG_LINK, '$1/…')
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/\n\s*\n/g, '\n\n')
    .trim();
}

/** The beginning of a text, as much of it as the budget allows. */
export function cutText(text: string, maxTokens: number): string {
  let short = text;
  for (let tokens = estimateTokens(short); tokens > maxTokens; tokens = estimateTokens(short)) {
    short = short.slice(0, Math.floor((short.length * maxTokens * 0.98) / tokens));
  }
  return short === text ? text : `${short.replace(/\p{Surrogate}$/u, '').trimEnd()} […]`;
}

/** The part of a long text that has most of the words. It starts at a paragraph. */
function excerpt(text: string, words: readonly string[], maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  let start = 0;
  let most = 0;
  let position = 0;
  for (const paragraph of text.split('\n\n')) {
    const lower = paragraph.toLowerCase();
    const found = words.filter((word) => lower.includes(word)).length;
    if (found > most) [start, most] = [position, found];
    position += paragraph.length + 2;
  }
  return cutText(start > 0 ? `[…] ${text.slice(start)}` : text, maxTokens);
}

/** A message and what a model gets to read of it. */
export interface MailText {
  message: Message;
  text: string;
}

/** What was left out of a conversation, so that the user can be told. */
export interface Trimmed {
  /** Older messages that are missing. */
  dropped: number;
  /** The newest message alone was too long, so its end is missing too. */
  cut: boolean;
}

/** What `prompts.ts` writes around each message: who sent it to whom, when and about what. */
const HEADER_TOKENS = 100;

const ownText = (message: Message) => cleanText(withoutQuotedReply(message.text));

/**
 * Makes a conversation fit. History that is quoted under a reply goes first, then the oldest messages. Only the
 * first message may keep what stands below it, because that is nowhere else.
 */
export function fitConversation(
  messages: readonly Message[],
  room: number,
): { mail: MailText[]; trimmed: Trimmed } {
  const mail: MailText[] = [];
  let left = room;
  for (const [index, message] of [...byDate(messages).entries()].reverse()) {
    const own = ownText(message);
    const versions = index === 0 ? [cleanText(message.text), own] : [own];
    const text = versions.find((version) => estimateTokens(version) + HEADER_TOKENS <= left);
    if (text === undefined) {
      if (mail.length > 0) return { mail, trimmed: { dropped: index + 1, cut: false } };
      const start = cutText(own, Math.max(0, left - HEADER_TOKENS));
      return { mail: [{ message, text: start }], trimmed: { dropped: index, cut: true } };
    }
    mail.unshift({ message, text });
    left -= estimateTokens(text) + HEADER_TOKENS;
  }
  return { mail, trimmed: { dropped: 0, cut: false } };
}

/**
 * Takes messages in the given order until the room is used up, and at most `each` tokens of every one. From a
 * long message it takes the part with most of the `words`.
 */
export function fitMessages(
  messages: readonly Message[],
  room: number,
  each: number,
  words: readonly string[] = [],
): MailText[] {
  const mail: MailText[] = [];
  let left = room;
  for (const message of messages) {
    const text = excerpt(ownText(message), words, each);
    left -= estimateTokens(text) + HEADER_TOKENS;
    if (left < 0) break;
    mail.push({ message, text });
  }
  return mail;
}
