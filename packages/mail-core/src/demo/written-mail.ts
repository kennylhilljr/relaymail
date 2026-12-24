import { newsletterHtml, receiptHtml } from './html-mail';
import { people as p, senders as s } from './people';
import type { ThreadSeed } from './seed-types';

/** The threads people will actually read. Everything else in the demo is generated in filler.ts. */
export const writtenMail: readonly ThreadSeed[] = [
  {
    account: 'work',
    subject: 'Q3 budget: where we landed',
    labels: ['Finance'],
    unread: 1,
    starred: true,
    messages: [
      {
        from: p.sarah,
        cc: [p.dana],
        when: [7, '16:42'],
        files: [{ name: 'q3-budget-v4.csv', size: 18_204 }],
        text: `Hi Alex,

The Q3 budget is done and Dana signed it this afternoon. Your number is $1.84M, which is $120k under what you asked for. Most of the cut came out of travel and the Rotterdam booth.

What changed for your team:
- Software is frozen at the Q2 level until August 15. Renewals are fine, new tools have to wait.
- Both contractors are approved through September 30.
- Travel drops from $65k to $40k.

I still need to know how you want to split the travel money between the two regions. If I don't hear from you by {+2} I'll go with half each.

Sarah`,
      },
      {
        from: 'me',
        when: [6, '09:05'],
        text: `Thanks for turning this around so fast. Two questions before I answer on travel. Does the contractor approval cover overtime during the cutover? And is the booth gone, or just smaller?

Alex`,
      },
      {
        from: p.sarah,
        when: [6, '11:31'],
        text: `Overtime is covered up to 15 hours a week each. Past that I'd want to know before it happens.

There's $22k left for the booth, so Kate would have to come back with something smaller. Tom thinks sharing a stand would work.

One more thing on the $120k. If on-time delivery stays above 94% through July, Dana will let us reopen $50k of it in the August review.

Sarah`,
      },
      {
        from: p.sarah,
        when: [1, '10:14'],
        text: `Morning. I'm still missing the travel split. Could you send me two numbers by {+2}? Anything that adds up to 40 works.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Carrier API cutover plan',
    labels: ['Customers'],
    unread: 1,
    messages: [
      {
        from: p.marcus,
        to: [p.priya, p.tom],
        when: [9, '10:02'],
        files: [{ name: 'cutover-plan.pdf', size: 214_880 }],
        text: `Draft plan for moving everyone to the new carrier API. We run both for a week, switch on {+5}, and keep the old one warm for ten days after that.

Still open:
- Who tells customers, and when
- Whether Fjord goes first or last
- Who makes the call to roll back

Shout if the date is a problem.

Marcus`,
      },
      {
        from: p.tom,
        to: [p.marcus, p.priya],
        when: [9, '11:20'],
        text: `Fjord can't be first. Jonas closes the quarter that week and will have my head. Can they go last?`,
      },
      {
        from: p.priya,
        to: [p.marcus, p.tom],
        when: [9, '13:48'],
        text: `The status page still says "legacy feed" in four places. I can fix that by {+1}, but someone needs to check the wording.`,
      },
      {
        from: 'me',
        to: [p.marcus, p.priya, p.tom],
        when: [8, '09:15'],
        text: `Fjord last is fine with me. Marcus, what does last mean in days?`,
      },
      {
        from: p.marcus,
        to: [p.priya, p.tom],
        when: [8, '09:52'],
        text: `Four days after everyone else, so {+9}. The old API then has to stay up until {+19} instead of {+15}. That costs about $900 more, which I'm okay with.`,
      },
      {
        from: 'me',
        to: [p.marcus, p.priya, p.tom],
        when: [8, '10:30'],
        text: `Agreed, let's do that. I'll own the customer notice and send it by {+2}. Tom, can you give me the list of accounts with custom mappings?`,
      },
      {
        from: p.tom,
        to: [p.marcus, p.priya],
        when: [7, '15:05'],
        files: [{ name: 'custom-mappings.csv', size: 6_310 }],
        text: `List attached, 14 accounts. Nobody has touched the mappings for the top three since 2023, so test those first.`,
      },
      {
        from: p.marcus,
        to: [p.priya, p.tom],
        when: [5, '17:40'],
        text: `Tested the three. Two pass. Dunmore Cold Storage fails because they send weights in pounds and leave out the unit. I'd rather fix it on our side than ask them to change. Half a day of work.

Rollback: I'll make the call between 6am and 6pm, and Mei has it overnight. If more than 2% of updates run late for 15 minutes we go back, no meeting.`,
      },
      {
        from: p.marcus,
        to: [p.priya, p.tom],
        when: [1, '16:21'],
        text: `Dunmore is fixed and last night's dry run was clean. We're still on for {+5}.

Alex, I need two things from you. The customer notice out by {+2}, and a yes to a release freeze from {+4} to {+6} so nobody ships on top of this.

Marcus`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Renewal before our quarter closes',
    labels: ['Customers'],
    unread: 2,
    messages: [
      {
        from: p.jonas,
        cc: [p.tom],
        when: [3, '08:17'],
        text: `Hi Alex,

Our contract with you ends on {+24} and I would like to settle the renewal before we close the quarter. Three things would make this easy for me:
- The same price per shipment up to 40,000 a month. We were at 36,200 last month.
- A credit for the two days when the ETAs were wrong. My team spent most of that weekend on the phone.
- A named person on support in our time zone.

If you can say yes to the first two this week, I will skip the tender.

Best regards,
Jonas Lindqvist
Fjord Freight`,
      },
      {
        from: p.tom,
        when: [2, '18:02'],
        text: `Just to you, before you answer Jonas. The price is fine, we already modelled 40k. The credit comes to about $3,100 and that's Sarah's call. Want me to ask her?`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Offer for the support lead role',
    labels: ['Hiring'],
    unread: 1,
    messages: [
      {
        from: p.grace,
        when: [1, '11:05'],
        text: `Hi Alex,

The panel wants to hire Hannah Brandt. Everyone voted yes, and Mei said it was the best incident walkthrough any candidate has given us.

Hannah is asking for $118k and the band stops at $112k. I can bridge that with a signing bonus if you give me $6k from your contractor line.

There's another offer on the table that expires on {+3}, so I'd like to call by {+2}. Is that a yes?

Grace`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'On-time numbers for the board',
    labels: ['Urgent'],
    unread: 1,
    messages: [
      {
        from: p.dana,
        when: 1.4,
        text: `Can you get me on-time delivery by region for the last two quarters before 4? One table is fine. The board asked about the Gulf ports again.

Dana`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'First-run screens, second pass',
    unread: 1,
    messages: [
      {
        from: p.priya,
        when: [1, '14:32'],
        files: [{ name: 'first-run-v2.pdf', size: 1_482_100 }],
        text: `The second pass is attached. I cut it from six steps to three, and nobody in the hallway test got stuck.

I'm unsure about step two. People who import a spreadsheet land there with nothing to do. We could skip it for them, or show a preview of their own data. Which would you pick?

Our review is on {+1} at 2, so a quick look before then would help.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Office move: desks and the third-floor room',
    messages: [
      {
        from: p.omar,
        when: [4, '09:40'],
        files: [{ name: 'floor-plan-level-2.pdf', size: 902_455 }],
        text: `The floor plan is attached. We get 64 desks for 71 people. The landlord also has a spare room on the third floor for $2,150 a month and wants to know by {+6}.`,
      },
      { from: 'me', when: [4, '10:10'], text: `How many people are in on the busiest day?` },
      {
        from: p.omar,
        when: [3, '15:22'],
        text: `Badge data says 58, on Tuesdays. So 64 works unless we hire more than six people before spring.

I'd still take the room for support, because of the phones. Want me to ask for a three-month term?`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Brightwater wants 24-hour incident notice',
    messages: [
      {
        from: p.elena,
        when: [2, '12:11'],
        files: [{ name: 'brightwater-dpa-redline.pdf', size: 318_020 }],
        text: `Brightwater sent back the data processing agreement. Two of their changes are fine. The third is a problem: they want to hear about any incident within 24 hours, and we promise 72 to everyone else.

I'd offer 48 and see if they take it. Can operations hit 48? I need an answer by {+4} because their legal team is out after that.

Elena`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Weekly numbers',
    messages: [
      {
        from: p.mei,
        to: [p.dana, p.marcus],
        when: [1, '08:00'],
        files: [{ name: 'weekly-numbers.csv', size: 9_120 }],
        text: `Week ending {-2}:
- On-time delivery 94.2%, up from 93.6%
- 41,300 shipments tracked
- 212 support tickets, 31 of them about the Sunday delay
- Median ETA error 38 minutes

Gulf ports are still the weak spot at 88.1%.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Noodles tomorrow?',
    messages: [
      {
        from: p.priya,
        to: [p.tom, p.mei],
        when: 3.2,
        text: `The new noodle place has a table for five tomorrow at 12:30. Who's in?`,
      },
      { from: p.tom, to: [p.priya, p.mei], when: 2.9, text: `Me. I'm having the one that made Omar cry.` },
    ],
  },
  {
    account: 'work',
    subject: 'What happened on Sunday',
    messages: [
      {
        from: p.marcus,
        to: [p.dana, p.mei, p.tom],
        when: [4, '18:45'],
        text: `Writing this up while it's fresh.

From 02:10 to 05:35 the ETA feed ran up to 48 minutes behind. A certificate expired on the queue we retired in March, and it turns out one consumer was still reading from it.

What we're changing:
- Certificates warn us 30 and 7 days before they expire
- The old queue is gone, and I checked twice
- Any ETA older than 10 minutes now shows as stale

The review is on {+1} at 10. Bring questions, nobody's in trouble.

Marcus`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Notes from our 1:1',
    messages: [
      {
        from: p.dana,
        when: [6, '17:20'],
        text: `So neither of us forgets:
- You'll draft the on-call policy before the end of the month
- I'll talk to Sarah about the August review
- We agreed to stop the Friday status mail, since nobody opens it

Dana`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Two options for Rotterdam',
    unread: 1,
    messages: [
      {
        from: p.kate,
        to: [p.tom],
        when: [5, '13:12'],
        text: `Hi both,

With $22k I can do one of these:
- Half of a 6 by 3 metre stand, shared with Dunmore. $19,400 with everything included.
- A 3 by 3 on the back wall. $15,800, and nowhere to keep boxes.

The organiser is holding the first one for us until {+7}. Do you want it?

Kate`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Lunch for the all-hands',
    messages: [
      {
        from: p.ravi,
        when: [2, '09:26'],
        text: `Hello Alex, for 71 people I can do lunch bowls at $14.50 a head or the buffet at $17. Last time you had nine vegetarians and two people who can't have gluten. Is that still right? I need final numbers by {+8}.

Ravi`,
      },
    ],
  },
  {
    account: 'work',
    subject: '4 tickets are waiting on you',
    messages: [
      {
        from: s.trackline,
        when: 6.3,
        bulk: true,
        text: `These tickets need an answer from you:
- TRK-3318 Refund for Dunmore, opened 2 days ago
- TRK-3307 Wrong port on 14 shipments, opened 3 days ago
- TRK-3295 Add a second contact for Fjord, opened 4 days ago
- TRK-3281 Export is missing the weight column, opened 6 days ago`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Invoice CF-20418 from CloudForge',
    labels: ['Finance'],
    messages: [
      {
        from: s.cloudforge,
        when: [3, '06:00'],
        bulk: true,
        files: [{ name: 'CF-20418.pdf', size: 48_210 }],
        html: receiptHtml({
          title: 'Invoice CF-20418',
          intro: 'Thanks for using CloudForge. We will charge the card ending in 4417 in seven days.',
          lines: [
            ['Compute, 6 machines', '$1,482.00'],
            ['Storage, 4.1 TB', '$391.40'],
            ['Traffic', '$253.00'],
            ['Support plan', '$190.00'],
          ],
          total: '$2,316.40',
        }),
      },
    ],
  },
  {
    account: 'work',
    subject: 'Why the Gulf is slow again',
    messages: [
      {
        from: s.freightWeekly,
        when: [1, '06:30'],
        bulk: true,
        html: newsletterHtml({
          name: 'Freight Weekly',
          accent: '#0b4f6c',
          image: { src: '/demo/ship.svg', alt: 'A container ship at anchor' },
          intro:
            'Fourteen ships were waiting outside Houston on Monday, the most since spring. We asked three terminal managers what is going on, and only one of them blamed the weather.',
          stories: [
            {
              title: 'The crane nobody can fix',
              text: 'A part that used to take nine days to arrive now takes seven weeks. One terminal has started borrowing from its neighbour at night.',
            },
            {
              title: 'Rates out of Busan',
              text: 'Spot prices fell 6% after two carriers added sailings. Contract prices have not moved.',
            },
            {
              title: 'Reader question',
              text: 'Should you pay for a guaranteed slot? We ran the numbers for a 40-foot box, and the answer depends on how late you can afford to be.',
            },
          ],
        }),
      },
    ],
  },
  {
    account: 'work',
    subject: 'Kernel Notes 212: the queue that would not die',
    messages: [
      {
        from: s.kernelNotes,
        when: [5, '07:00'],
        bulk: true,
        text: `This week a reader sent in a queue that had been switched off for two years and was still delivering messages.

- How to find consumers you forgot about
- A small tool that reads certificate dates from a config folder
- Letters: three people defend cron

Read online: https://example.com/kernel-notes/212`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'New sign-in to your Harborline account',
    messages: [
      {
        from: s.security,
        when: [2, '07:55'],
        bulk: true,
        text: `Your account was used on a new device.

Device: MacBook Air
Browser: Safari
Time: 07:54

If this was you, there is nothing to do. If it wasn't, change your password and tell IT.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Interview loop for the support lead',
    folder: 'Archive',
    labels: ['Hiring'],
    messages: [
      {
        from: p.grace,
        to: [p.mei, p.marcus],
        when: [12, '10:44'],
        text: `Three candidates next week. Mei takes the incident walkthrough, Marcus the systems chat, and Alex the last half hour. Scorecards are due the same day, please.`,
      },
      {
        from: 'me',
        to: [p.grace],
        when: [12, '11:02'],
        text: `Works for me. Can I get the CVs the night before?`,
      },
      { from: p.grace, when: [12, '11:09'], text: `They're in the shared folder already.` },
    ],
  },
  {
    account: 'work',
    subject: 'Parking passes for the new building',
    folder: 'Office move',
    messages: [
      {
        from: p.omar,
        when: [8, '11:11'],
        text: `We have 12 spaces and 19 people who drive. I'll run a monthly draw unless someone has a better idea. Bikes go in the cage by the loading dock, and the code is on the door.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Notes from the Oslo visit',
    folder: 'Fjord Freight',
    labels: ['Customers'],
    messages: [
      {
        from: p.jonas,
        when: [34, '15:20'],
        text: `Thank you for coming all this way. Here is what we agreed:
- You will show port congestion next to each ETA
- We will send cleaner container numbers
- We talk again when the quarter closes

Jonas`,
      },
      {
        from: 'me',
        when: [33, '09:02'],
        text: `Thanks for having us, and for the waffles. The congestion view is on Marcus's list for next month.`,
      },
    ],
  },
  {
    account: 'work',
    subject: 'Laptop swap',
    folder: 'Archive',
    messages: [
      {
        from: p.omar,
        when: [11, '10:00'],
        text: `Your laptop is four years old, so you're due a new one. Same model or the lighter one? Bring the old one by my desk once your files are over.`,
      },
      { from: 'me', when: [11, '10:20'], text: `The lighter one, please. My bag thanks you.` },
    ],
  },
  {
    account: 'work',
    subject: 'On-call policy draft',
    snoozedFor: 3,
    messages: [
      {
        from: p.mei,
        cc: [p.marcus],
        when: [5, '16:05'],
        text: `I put the comments from the team into one place. The two that keep coming up are pay for weekend shifts and who covers holidays. Could you take a pass before we show it to Dana?`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Sunday',
    labels: ['Family'],
    unread: 1,
    messages: [
      {
        from: p.rosa,
        when: 5.1,
        text: `Are you coming on Sunday? Nina is bringing the new boyfriend and I would like you there for support. Mine, not his. Six o'clock.

Bring back the big pan please.

Mamá`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Lisbon in May?',
    labels: ['Travel'],
    unread: 1,
    messages: [
      {
        from: p.ben,
        to: [p.nina],
        when: [6, '20:14'],
        text: `Flights to Lisbon are $310 return in the second week of May. I will book tonight if two other people say yes and mean it.`,
      },
      {
        from: p.nina,
        to: [p.ben],
        when: [6, '21:03'],
        text: `Yes, and I mean it. I can take the whole week.`,
      },
      {
        from: 'me',
        to: [p.ben, p.nina],
        when: [5, '08:40'],
        text: `I'm in from the Thursday to the Monday. Can we stay somewhere with a kitchen?`,
      },
      {
        from: p.nina,
        to: [p.ben],
        when: [3, '19:30'],
        text: `Found a flat in Graça with three bedrooms and a proper stove, €142 a night. The owner is holding it for us until {+3}. Are we doing this or not?`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Boiler check',
    labels: ['Home'],
    unread: 1,
    messages: [
      {
        from: p.paul,
        when: [2, '15:48'],
        text: `Hi Alex, the yearly boiler check is due. The engineer can come on {+6} between 8 and 12, or on {+7} after 2. Somebody has to be in. Which one suits you?

Paul`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Your appointment is confirmed',
    messages: [
      {
        from: s.dentist,
        when: [9, '09:00'],
        bulk: true,
        files: [{ name: 'appointment.ics', size: 512 }],
        text: `We'll see you on {+11} at 8:40 with Dr. Lam. Please come ten minutes early to update your insurance. To move the appointment, call us at least a day ahead.`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Booking QX7T2P: Boston to Chicago',
    labels: ['Travel'],
    messages: [
      {
        from: s.skylark,
        when: [4, '12:31'],
        bulk: true,
        files: [{ name: 'itinerary-QX7T2P.pdf', size: 71_004 }],
        html: receiptHtml({
          title: 'You are booked, Alex',
          intro: 'Confirmation code <strong>QX7T2P</strong>. Check-in opens 24 hours before departure.',
          lines: [
            ['SK 418, Boston 7:05 to Chicago 8:55', '$148.00'],
            ['SK 431, Chicago 18:20 to Boston 21:35', '$161.00'],
            ['Seat 14A, both ways', '$24.00'],
          ],
          total: '$333.00',
        }),
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Your order is on its way',
    messages: [
      {
        from: s.northstar,
        when: [1, '10:12'],
        bulk: true,
        html: receiptHtml({
          title: 'Order NS-8841 has shipped',
          intro:
            'It should be with you in two days. The beans were roasted yesterday, so give them until the weekend.',
          lines: [
            ['Harbor blend, 2 x 340 g', '$31.00'],
            ['Shipping', '$7.50'],
          ],
          total: '$38.50',
        }),
      },
    ],
  },
  {
    account: 'personal',
    subject: 'The case for smaller maps',
    messages: [
      {
        from: s.paperRoute,
        when: [2, '07:15'],
        bulk: true,
        html: newsletterHtml({
          name: 'Paper Route',
          accent: '#b3401f',
          image: { src: '/demo/coast.svg', alt: 'A hand-drawn map of a coastline' },
          intro:
            'In 1931 a schoolteacher in Maine drew the only accurate map of her island. It fits on a postcard. The government chart of the same place is a metre wide and has the ferry landing on the wrong side.',
          stories: [
            {
              title: 'What she left out',
              text: 'No contour lines, no roads that led only to someone’s house, and no names she could not confirm with two neighbours.',
            },
            {
              title: 'Walk of the month',
              text: 'Nine kilometres along the old mail route above Camden. Go early, because the café closes at two.',
            },
          ],
        }),
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Bread for people who forget about bread',
    messages: [
      {
        from: s.slowKitchen,
        when: [6, '08:00'],
        bulk: true,
        html: newsletterHtml({
          name: 'Slow Kitchen',
          accent: '#7a5c1e',
          image: { src: '/demo/bread.svg', alt: 'A round loaf on a board' },
          intro:
            'This dough waits for you. Mix it before bed, ignore it until dinner the next day, and it only gets better. We left one batch for 40 hours and preferred it.',
          stories: [
            {
              title: 'You need four things',
              text: '500 g of flour, 390 g of water, 10 g of salt and a quarter teaspoon of yeast. Weigh the water too.',
            },
            {
              title: 'A soup to go with it',
              text: 'White beans, one lemon, and more olive oil than feels polite.',
            },
          ],
        }),
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Lake photos',
    starred: true,
    labels: ['Family'],
    messages: [
      {
        from: p.nina,
        when: [10, '18:00'],
        text: `The album is up: https://example.com/album/lake

Don't show Mamá number 14.`,
      },
      { from: 'me', when: [10, '18:20'], text: `Too late. She has it as her phone background.` },
    ],
  },
  {
    account: 'personal',
    subject: 'Your bike is ready',
    messages: [
      {
        from: s.bikes,
        when: [3, '16:10'],
        text: `Your bike is ready to collect. We fitted a new chain and front brake pads, $86 in total. The back tyre will last you until about March. Open until 7.`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Renewal notice for policy FH-20931',
    labels: ['Home', 'Bills'],
    messages: [
      {
        from: s.insurance,
        when: [7, '05:30'],
        bulk: true,
        files: [{ name: 'FH-20931-renewal.pdf', size: 133_702 }],
        text: `Your renter's insurance renews on {+21}. The new price is $17.40 a month, up from $16.80. You don't need to do anything unless your address or the value of your things has changed.`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Book club: pick the next one',
    messages: [
      {
        from: p.ben,
        to: [p.nina],
        when: [4, '19:45'],
        text: `It's between the lighthouse one, the one about the chess scandal, and the 700-page one Nina keeps suggesting. Votes by {+1}. If you don't vote you have to read the long one.`,
      },
      { from: p.nina, to: [p.ben], when: [4, '20:01'], text: `It's 640 pages and it's very good.` },
    ],
  },
  {
    account: 'personal',
    subject: 'Two items are due soon',
    messages: [
      {
        from: s.library,
        when: [1, '09:00'],
        bulk: true,
        text: `These are due on {+4}:
- The Salt Road
- Repairing Small Engines

You can renew each of them twice.`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Your statement is ready',
    labels: ['Bills'],
    messages: [
      {
        from: s.bank,
        when: [8, '04:10'],
        bulk: true,
        text: `The statement for your account ending in 2207 is ready. We never put balances in email. Sign in on our website or in the app to read it.`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Receipt for alexrivera.example',
    folder: 'Archive',
    labels: ['Bills'],
    messages: [
      {
        from: s.nameplate,
        when: [13, '03:00'],
        bulk: true,
        html: receiptHtml({
          title: 'Your domain is renewed',
          intro: 'alexrivera.example is yours for another year.',
          lines: [['Renewal, 1 year', '$14.00']],
          total: '$14.00',
        }),
      },
    ],
  },
  {
    account: 'personal',
    subject: 'The bean recipe',
    folder: 'Archive',
    starred: true,
    labels: ['Family'],
    messages: [
      {
        from: p.rosa,
        when: [15, '17:32'],
        text: `You asked, so here it is. Soak the beans overnight. One onion, one whole head of garlic, a bay leaf, and nothing else until they are soft. Salt at the end. If you add the salt early I will know.

Mamá`,
      },
    ],
  },
  {
    account: 'personal',
    subject: 'Final notice about your parcel',
    folder: 'Spam',
    unread: 1,
    messages: [
      {
        from: s.parcel,
        when: [1, '03:12'],
        bulk: true,
        text: `Dear customer, your parcel is waiting and a small fee of $1.99 is needed. Confirm your card in the next 12 hours or it will be returned.`,
      },
    ],
  },
];
