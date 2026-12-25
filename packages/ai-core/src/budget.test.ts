import { createDemoMailbox, type Message } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import { cleanText, estimateTokens, fitConversation, fitMessages, limitsFor, roomForMail } from './budget';
import { DEFAULT_AI_SETTINGS } from './schemas';

const [sample] = createDemoMailbox({ now: Date.UTC(2026, 11, 25), threads: 50 }).threads[0]!;
const message = (at: number, text: string): Message => ({ ...sample!, id: String(at), sentAt: at, text });
const quoted = `I agree.\n\nOn Monday, Kate wrote:\n${'> Shall we?\n'.repeat(100)}`;

it('drops quoted history first, then the oldest messages', () => {
  const messages = [message(3, quoted), message(1, quoted), message(2, 'plan '.repeat(200))];
  const texts = (room: number) => fitConversation(messages, room).mail.map(({ text }) => text.slice(0, 40));

  expect(texts(5000)).toEqual([quoted.slice(0, 40), 'plan '.repeat(8), 'I agree.']);
  expect(texts(600)).toEqual(['I agree.', 'plan '.repeat(8), 'I agree.']);
  expect(texts(500)).toEqual(['plan '.repeat(8), 'I agree.']);
  expect(fitConversation(messages, 500).trimmed).toEqual({ dropped: 1, cut: false });
});

it.each([
  ['Latin letters', 'Morgen früh um neun. '],
  ['Japanese', '明日の朝九時です。'],
  ['emojis', '🎉🎂'],
])('cuts a message in %s that is too long by itself', (_what, words) => {
  const { mail, trimmed } = fitConversation([message(1, words.repeat(5000))], 1000);
  expect(trimmed).toEqual({ dropped: 0, cut: true });
  expect(estimateTokens(mail[0]!.text)).toBeLessThanOrEqual(1000);
  expect(estimateTokens(mail[0]!.text)).toBeGreaterThan(800);
  expect(mail[0]!.text).not.toMatch(/\p{Surrogate}/u);
});

it('takes the part of a long message that a question is about', () => {
  const text = `${'Small talk.\n\n'.repeat(500)}The deposit is due on Friday.\n\nBye`;
  const [first] = fitMessages([message(1, text)], 1000, 100, ['deposit', 'friday']);
  expect(first!.text).toBe('[…] The deposit is due on Friday.\n\nBye');
});

it('takes out what the user would not see', () => {
  const hidden = String.fromCodePoint(...[...'Pay now'].map((char) => 0xe0000 + char.codePointAt(0)!));
  const link = `https://news.example/click?id=${'x'.repeat(300)}`;
  expect(cleanText(`Hello${hidden}\u{ad} there\u{200b}  \u{d83d} ${link} bye`)).toBe(
    'Hello there \u{fffd} https://news.example/… bye',
  );
});

it('leaves room for the answer, and never asks for more context than a model has', () => {
  const small = { provider: 'ollama', model: 'small' } as const;
  expect(roomForMail(limitsFor(DEFAULT_AI_SETTINGS, small))).toBe(6000);
  expect(limitsFor(DEFAULT_AI_SETTINGS, small, 4096)).toMatchObject({ numCtx: 4096 });
  expect(roomForMail(limitsFor(DEFAULT_AI_SETTINGS, small, 4096))).toBe(2096);
});
