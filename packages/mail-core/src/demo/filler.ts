import type { Address } from '../schemas';
import { senders } from './people';
import { createRandom, type Random } from './random';
import { atTime, formatDay, type MessageSeed, type ThreadSeed } from './seed-types';

const FIRST =
  'Ada Amir Anya Bea Carlos Chloe Dev Elif Farah Felix Gwen Hugo Ines Ivan Jade Kofi Lena Luca Maya Nils Noor Owen Petra Rafa Ruth Sami Tess Uma Viktor Wren Yusuf Zoe'.split(
    ' ',
  );
const LAST =
  'Abbott Bauer Costa Dunn Eriksen Farrell Gupta Hale Ito Jensen Kaur Lowe Mbeki Novak Ortega Park Quist Reyes Sato Tran Usman Vance Weiss Young'.split(
    ' ',
  );
const COMPANIES = [
  'Dunmore Cold Storage',
  'Atlas Pallets',
  'Blue Heron Shipping',
  'Cobalt Tooling',
  'Eastgate Foods',
  'Greenline Rail',
  'Hollis and Sons',
  'Kestrel Imports',
  'Lumen Paper',
  'Meridian Glass',
  'Orchard Supply',
  'Pinecrest Dairy',
];
const CITIES = [
  'Rotterdam',
  'Savannah',
  'Felixstowe',
  'Gdansk',
  'Busan',
  'Valencia',
  'Oakland',
  'Halifax',
  'Antwerp',
  'Gothenburg',
  'Houston',
  'Genoa',
];
const DISHES = [
  'lentils with burnt onions',
  'a very plain omelette',
  'plum cake',
  'cold noodles',
  'roast cabbage',
  'fish stew for six',
];
const REPLIES = [
  'Works for me.',
  'Thanks, got it.',
  'Done. Anything else?',
  'I need a day to check, then I will come back to you.',
  'Can we talk about this on the phone?',
  'Perfect, see you then.',
  'That is not what I have here. Let me look again.',
];

interface Template {
  account: 'work' | 'personal';
  /** Leave it out for mail from a random person. */
  sender?: Address;
  subject: string;
  text: string;
  file?: string;
}

const WORK_PEOPLE: readonly Template[] = [
  {
    account: 'work',
    subject: 'Rate for {city}',
    text: 'Hi Alex, what would two extra loads a week out of {city} cost us? We have {n} pallets to move by {day} and our usual carrier is full.',
  },
  {
    account: 'work',
    subject: 'Paperwork for {code}',
    text: 'The customs form for {code} has no signature on page two. Can you resend it today? The driver is waiting in {city}.',
  },
  {
    account: 'work',
    subject: 'Visit on {day}',
    text: 'I am in town on {day} and would like to drop by. Is 10:30 any good? I can bring the {company} figures.',
  },
  {
    account: 'work',
    subject: 'New contact at {company}',
    text: '{name} takes over our account next month. Please copy us both until then.',
  },
  {
    account: 'work',
    subject: 'Pallet count for {code}',
    text: 'We counted {n} pallets and the sheet says {m}. I have photos if you need them.',
    file: '{code}-count.csv',
  },
  {
    account: 'work',
    subject: 'After our call',
    text: 'Good talking to you. I will send the lane list by {day}, and you were going to check transit times for {city}.',
  },
  {
    account: 'work',
    subject: 'Slot at the {city} terminal',
    text: 'They offered 06:15 or 13:40 on {day}. I took the later one. Shout if that breaks something.',
  },
  {
    account: 'work',
    subject: 'Row {n} in the {city} report',
    text: 'This one looks high to me. Is it on the old tariff or the new one?',
  },
];
const PERSONAL_PEOPLE: readonly Template[] = [
  {
    account: 'personal',
    subject: 'Free on {day}?',
    text: 'A few of us are getting dinner on {day} and there is room for one more. {name} is cooking, so eat something first.',
  },
  {
    account: 'personal',
    subject: 'That book',
    text: 'Finished it. The ending annoyed me and I still want to talk about it. Swap you for the one with the lighthouse?',
  },
  {
    account: 'personal',
    subject: 'Your spare keys',
    text: 'I still have them. I can bring them over on {day} or leave them with {name}.',
  },
  {
    account: 'personal',
    subject: 'Game moved to {day}',
    text: 'The pitch is booked out, so we play on {day} instead. We are {n} people, which is one too few.',
  },
];
const BULK: readonly Template[] = [
  {
    account: 'work',
    sender: senders.trackline,
    subject: 'Shipment {code} cleared customs in {city}',
    text: 'Shipment {code} cleared customs in {city} and has left the terminal. Expected delivery: {day}.',
  },
  {
    account: 'work',
    sender: senders.trackline,
    subject: 'Delay on {code}',
    text: '{code} is now due in {city} on {day}, {n} hours later than planned. Reason given by the carrier: berth not available.',
  },
  {
    account: 'work',
    sender: senders.trackline,
    subject: 'Report ready: {city} lanes',
    text: 'Your report for the {city} lanes is ready. It covers {m} shipments, {n} of them with exceptions.',
    file: '{city}-lanes.csv',
  },
  {
    account: 'work',
    sender: senders.freightWeekly,
    subject: 'Freight Weekly: a slow month in {city}',
    text: 'Volumes through {city} fell {n}% this month. {company} moved some of its freight to rail, and two carriers dropped a sailing. Unsubscribe: https://example.com/unsubscribe',
  },
  {
    account: 'work',
    sender: senders.cloudforge,
    subject: 'Invoice {code} from CloudForge',
    text: 'Invoice {code} for ${amount} is attached. We will charge your card on {day}.',
    file: '{code}.pdf',
  },
  {
    account: 'personal',
    sender: senders.northstar,
    subject: 'Your order {code} has shipped',
    text: 'Order {code} is on its way and should arrive on {day}. Total: ${amount}.',
  },
  {
    account: 'personal',
    sender: senders.slowKitchen,
    subject: 'Slow Kitchen: {dish}',
    text: 'This week we made {dish} four times so that you only have to make it once. The trick is to salt it earlier than you think. Unsubscribe: https://example.com/unsubscribe',
  },
  {
    account: 'personal',
    sender: senders.paperRoute,
    subject: 'Paper Route: walking to {city}',
    text: 'A reader walked to {city} with a map from 1952 and got lost {n} times. We printed the map, the route and one apology. Unsubscribe: https://example.com/unsubscribe',
  },
  {
    account: 'personal',
    sender: senders.bank,
    subject: 'Your statement is ready',
    text: 'The statement for your account ending in {m} is ready. Sign in to read it.',
  },
  {
    account: 'personal',
    sender: senders.library,
    subject: 'A book you reserved is here',
    text: 'Your reservation is on the shelf by the front desk until {day}.',
  },
];

function person(random: Random): Address {
  const first = random.pick(FIRST);
  const last = random.pick(LAST);
  const domain = random.pick(COMPANIES).toLowerCase().replace(/\W+/g, '');
  return { name: `${first} ${last}`, email: `${first}.${last}@${domain}.example`.toLowerCase() };
}

function slots(random: Random, sentAt: number): (text: string) => string {
  const values: Record<string, string> = {
    city: random.pick(CITIES),
    company: random.pick(COMPANIES),
    name: person(random).name,
    dish: random.pick(DISHES),
    code: `HX-${random.int(10_000, 99_999)}`,
    amount: `${random.int(12, 980)}.${random.int(10, 99)}`,
    n: String(random.int(2, 30)),
    m: String(random.int(1000, 9000)),
    day: formatDay(sentAt + random.int(2, 6) * 86_400_000),
  };
  return (text) => text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

function pickTemplate(random: Random): Template {
  const roll = random.next();
  if (roll < 0.3) return random.pick(WORK_PEOPLE);
  return random.pick(roll < 0.42 ? PERSONAL_PEOPLE : BULK);
}

const FOLDERS = { work: ['Carrier API', 'Office move', 'Fjord Freight', 'Dunmore'], personal: ['Receipts'] };
const LABELS = { work: ['Finance', 'Hiring', 'Customers'], personal: ['Family', 'Travel', 'Home', 'Bills'] };

/** Generates believable everyday mail, newest first, spread over about two years. */
export function fillerMail(count: number, now: number, seed: number): ThreadSeed[] {
  const random = createRandom(seed);
  return Array.from({ length: count }, (_, index) => {
    const daysAgo = 1 + Math.floor((index / count) * 720);
    const time = `${random.int(7, 19)}:${random.int(0, 59)}`;
    const template = pickTemplate(random);
    const fill = slots(random, atTime(now, -daysAgo, time));
    const from = template.sender ?? person(random);
    const messages: MessageSeed[] = [
      {
        from,
        when: [daysAgo, time],
        text: fill(template.text),
        ...(template.sender ? { bulk: true } : {}),
        ...(template.file ? { files: [{ name: fill(template.file), size: random.int(4000, 400_000) }] } : {}),
      },
    ];
    const replies = template.sender ? 0 : random.pick([0, 0, 1, 1, 2, 3]);
    for (let reply = 0; reply < replies; reply++) {
      const hour = Math.min(23, Number(time.split(':')[0]) + reply + 1);
      messages.push({
        from: reply % 2 === 0 ? 'me' : from,
        when: [daysAgo, `${hour}:${random.int(0, 59)}`],
        text: random.pick(REPLIES),
      });
    }
    const roll = random.next();
    const folder =
      daysAgo < 12
        ? 'Inbox'
        : roll < 0.04
          ? random.pick(FOLDERS[template.account])
          : roll < 0.05
            ? 'Trash'
            : 'Archive';
    return {
      account: template.account,
      subject: fill(template.subject),
      folder,
      labels: random.chance(0.12) ? [random.pick(LABELS[template.account])] : [],
      unread: daysAgo < 3 && replies === 0 && random.chance(0.3) ? 1 : 0,
      messages,
    };
  });
}
