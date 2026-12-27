/** A question in everyday words, taken apart for the search. */
export interface Question {
  /** As the user typed it. */
  text: string;
  /** The words worth looking for, in lower case. */
  words: string[];
  /** When the mail it asks about was sent. `to` is the first moment after that. */
  span: { from: number; to: number } | null;
}

/** English words that say nothing about the mail somebody is looking for. */
const FILLER = new Set(
  (
    'a about after again all also am an and any anybody anyone anything are as ask asked asking at be been ' +
    'before between but by came can come coming could did do does down during email emails ever everything ' +
    'find first for from gave get getting give go got had happen happened happening has have he her him his ' +
    'how i if in into is it its just know last latest let list mail mails many me mention mentioned message ' +
    'messages much my need needs never new news not now of off on or our out over per please read received ' +
    'regarding reply ' +
    'said say saying says send sent she should show since so some somebody someone something still summarize ' +
    'tell than thanks that the their them then there these they thing things think this those to told too ' +
    'under until up us via want was we were what whats when where whether which who whom whose why will with ' +
    'would write wrote yet you your'
  ).split(' '),
);

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

type SpanReader = (now: Date, parts: readonly string[]) => [from: number, to: number];

/** Midnight at the start of a day, counted from today. */
const day = (now: Date, offset: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).getTime();
const month = (now: Date, offset: number) => new Date(now.getFullYear(), now.getMonth() + offset).getTime();
const year = (now: Date, offset: number) => new Date(now.getFullYear() + offset, 0).getTime();

const sinceMonday = (now: Date) => (now.getDay() + 6) % 7;

/** The first one that fits counts. Weeks start on Sunday for some people, so they get one more day here. */
const SPANS: readonly (readonly [RegExp, SpanReader])[] = [
  [/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/, (now) => [day(now, 0), day(now, 1)]],
  [/\byesterday\b/, (now) => [day(now, -1), day(now, 0)]],
  [/\bthis week\b/, (now) => [day(now, -sinceMonday(now) - 1), day(now, 1)]],
  [/\blast week\b/, (now) => [day(now, -sinceMonday(now) - 8), day(now, -sinceMonday(now))]],
  [/\bthis month\b/, (now) => [month(now, 0), day(now, 1)]],
  [/\blast month\b/, (now) => [month(now, -1), month(now, 0)]],
  [/\bthis year\b/, (now) => [year(now, 0), day(now, 1)]],
  [/\blast year\b/, (now) => [year(now, -1), year(now, 0)]],
  [
    /\b(?:last|past) (?:(\d{1,3}) )?(day|week|month|year)s?\b/,
    (now, [count, unit = '']) => [day(now, -Number(count ?? 1) * (UNIT_DAYS[unit] ?? 1)), day(now, 1)],
  ],
  [
    // Any other day may be one that is still to come.
    new RegExp(`(?:\\blast |(?<=\\bsince ))(${WEEKDAYS.join('|')})\\b`),
    (now, [name = '']) => {
      const daysAgo = (now.getDay() - WEEKDAYS.indexOf(name) + 7) % 7 || 7;
      return [day(now, -daysAgo), day(now, 1 - daysAgo)];
    },
  ],
];

/** Understands times only in English. In other languages every word is looked for, and the rarest count most. */
export function readQuestion(text: string, now = Date.now()): Question {
  const today = new Date(now);
  let rest = text.toLowerCase();
  let span: Question['span'] = null;
  for (const [pattern, read] of SPANS) {
    const match = pattern.exec(rest);
    if (!match) continue;
    const [from, to] = read(today, match.slice(1));
    // "Since last week" goes on until now.
    const goesOn = /\bsince (?:the )?$/.test(rest.slice(0, match.index));
    span = { from, to: goesOn ? day(today, 1) : to };
    rest = rest.replace(pattern, ' ');
    break;
  }
  const words = rest
    // "Didn't" and "can't" say as little as "did" and "can".
    .replace(/\p{L}+n['’]t\b/gu, ' ')
    .replace(/['’](?:s|re|ll|ve|d|m)\b/g, '')
    .split(/[\p{Z}\p{P}\p{Cc}]+/u)
    .filter((word) => word !== '' && !FILLER.has(word));
  return { text, words: [...new Set(words)], span };
}
