import { createDemoMailbox, type Message } from '@relaymail/mail-core';
import { expect, it } from 'vitest';
import {
  cleanText,
  estimateTokens,
  excerpt,
  fitConversation,
  fitMessages,
  limitsFor,
  roomForMail,
} from './budget';
import { DEFAULT_AI_SETTINGS } from './schemas';

const [sample] = createDemoMailbox({ now: Date.UTC(2026, 11, 25), threads: 50 }).threads[0]!;
const message = (at: number, text: string, subject = 'Re: Plan'): Message => ({
  ...sample!,
  id: String(at),
  sentAt: at,
  text,
  subject,
});
const frameOf = () => 100;
const quote = `On Monday, Kate wrote:\n${'> Shall we?\n'.repeat(100)}`;

// The numbers are what the tokenizers of Qwen 2.5 and GPT count, whichever is higher.
it.each([
  [
    'English',
    'Thanks for sending the numbers over. Could you check whether the delivery date still holds?',
    17,
  ],
  ['German', 'Könntest du bitte prüfen, ob die Überweisung für die Büromöbel schon rausgegangen ist?', 29],
  ['numbers', '2026-12-25\t1,234.56\t78%\n'.repeat(3), 69],
  ['Japanese', '明日の朝九時に会議室でお会いしましょう。', 16],
  ['emojis', '🎉🎂👍🏽', 7],
])('estimates the tokens of %s on the high side', (_what, text, real) => {
  expect(estimateTokens(text)).toBeGreaterThanOrEqual(real);
  expect(estimateTokens(text)).toBeLessThan(2.5 * real);
});

it('drops quoted history, and the oldest messages when there is no room for them', () => {
  const messages = [
    message(3, `I agree.\n\n${quote}`),
    message(1, `Hello.\n\n${quote}`),
    message(2, 'plan '.repeat(200)),
  ];
  const fit = (room: number) => {
    const { mail, trimmed } = fitConversation(messages, room, frameOf);
    return [mail.map(({ text }) => text.slice(0, 9)), trimmed];
  };
  // What stands below the first message is nowhere else.
  expect(fitConversation(messages, 5000, frameOf).mail[0]!.text).toContain('> Shall we?');
  expect(fit(5000)).toEqual([['Hello.\n\nO', 'plan plan', 'I agree.'], { dropped: 0, cut: false }]);
  expect(fit(900)).toEqual([['Hello.\n\nO', 'plan plan', 'I agree.'], { dropped: 0, cut: true }]);
  expect(fit(600)).toEqual([['plan plan', 'I agree.'], { dropped: 1, cut: false }]);
});

/** A reply with the answer below everything it quotes, as on many mailing lists. */
const longQuote = `On Monday, Kate wrote:\n${'> We talked about many things.\n'.repeat(1000)}> Is the launch on?\n\nNo, it is off.`;

it('shortens a long quote before it loses the answer below it or the message before it', () => {
  const messages = [message(1, 'Hello.'), message(2, longQuote)];
  const { mail, trimmed } = fitConversation(messages, 1000, frameOf);
  expect(mail[0]!.text).toBe('Hello.');
  expect(mail[1]!.text).toMatch(
    /^On Monday, Kate wrote:\n> \[…\]\n(?:> We talked.+\n)+> Is the launch on\?\n\nNo, it is off\.$/,
  );
  expect(trimmed).toEqual({ dropped: 0, cut: true });
});

it('keeps all of a forward, because what it passes on is new', () => {
  const forward =
    'What do you think?\n\n---------- Forwarded message ---------\nFrom: Kate\nDate: Monday\n\nHi.';
  const messages = [message(1, 'Any news?'), message(2, forward, 'Fwd: Plan')];
  expect(fitConversation(messages, 1000, frameOf).mail[1]!.text).toBe(forward.replace('----------', '---'));
});

it.each([
  ['Latin letters', 'Morgen früh um neun. '],
  ['Japanese', '明日の朝九時です。'],
  ['emojis', '🎉🎂'],
])('cuts a message in %s that is too long by itself', (_what, words) => {
  const { mail, trimmed } = fitConversation([message(1, words.repeat(5000))], 1000, frameOf);
  expect(trimmed).toEqual({ dropped: 0, cut: true });
  expect(estimateTokens(mail[0]!.text)).toBeLessThanOrEqual(900);
  expect(estimateTokens(mail[0]!.text)).toBeGreaterThan(700);
  expect(mail[0]!.text).not.toMatch(/\p{Surrogate}/u);
});

it('shares the room between separate messages', () => {
  const found = ['short', 'long '.repeat(5000), 'long '.repeat(5000)].map((text, at) => ({
    message: message(at, text),
    text,
  }));
  const { mail, trimmed } = fitMessages(found, 1500, frameOf);
  const sizes = mail.map(({ text }) => estimateTokens(text));
  expect(trimmed).toEqual({ dropped: 0, cut: true });
  expect(sizes[0]).toBe(2);
  expect(sizes[1]).toBe(sizes[2]);
  expect(300 + sizes.reduce((sum, size) => sum + size, 0)).toBeGreaterThan(1400);
  expect(300 + sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(1500);
});

it('leaves out separate messages that don’t fit with what is written around them', () => {
  const found = Array.from({ length: 12 }, (_, at) => ({ message: message(at, 'Yes.'), text: 'Yes.' }));
  const { mail, trimmed } = fitMessages(found, 1000, (item) => (item.id === '0' ? 700 : 100));
  expect(mail.map((item) => item.message.id)).toEqual(['0', '1', '2']);
  expect(trimmed).toEqual({ dropped: 9, cut: false });
});

it('takes the answer below a long quote, also when only the quote has the words of the question', () => {
  const found = [{ message: message(1, longQuote), text: longQuote }];
  const [only] = fitMessages(found, 500, frameOf, ['talked', 'things', 'launch']).mail;
  expect(only!.text).toMatch(/> Is the launch on\?\n\nNo, it is off\.$/);
});

it.each([
  ['at its paragraph', 'Hi.\n\nOne more thing. The deposit is due on Friday.', 'One more thing. The'],
  ['at its line in a long paragraph', `${'Small talk.\n'.repeat(500)}The deposit is due.`, 'The deposit is'],
  ['at its sentence in a long line', `${'Small talk. '.repeat(500)}The deposit is due.`, 'The deposit is'],
])('takes the part of a message that a question is about, %s', (_where, text, start) => {
  const long = `${'Small talk.\n\n'.repeat(500)}${text}\n\nBye`;
  expect(excerpt(long, ['deposit', 'friday'], 100)).toMatch(new RegExp(`^\\[…\\] ${start}`));
});

it('takes out what the user would not see', () => {
  const hidden = String.fromCodePoint(...[...'Pay now'].map((char) => 0xe0000 + char.codePointAt(0)!));
  expect(cleanText(`Hello${hidden}\u{ad} there\u{200b}  \u{d83d}!`)).toBe('Hello there \u{fffd}!');
  // Two halves of a hidden character, held apart by another one.
  expect(cleanText('a\u{db40}\u{200b}\u{dc41}b')).toBe('a\u{fffd}\u{fffd}b');
});

it('shortens tracking links and drawn lines, and nothing that stands beside them', () => {
  const link = `https://news.example/click?id=${'x'.repeat(300)}`;
  expect(cleanText(`See ${link} or bye\n${'='.repeat(70)}`)).toBe('See https://news.example/… or bye\n===');
  const text = `詳細はhttps://example.jp/infoをご覧ください。${'明日の朝九時です。'.repeat(20)}`;
  expect(cleanText(text)).toBe(text);
});

it('leaves room for the answer, and never asks for more context than a model has', () => {
  const small = { provider: 'ollama', model: 'small' } as const;
  expect(roomForMail(limitsFor(DEFAULT_AI_SETTINGS, small), 500)).toBe(6000);
  expect(limitsFor(DEFAULT_AI_SETTINGS, small, 4096)).toMatchObject({ numCtx: 4096 });
  expect(roomForMail(limitsFor(DEFAULT_AI_SETTINGS, small, 4096), 500)).toBe(2096);
  expect(roomForMail(limitsFor(DEFAULT_AI_SETTINGS, small, 2048), 500)).toBe(774);
});
