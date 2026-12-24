import type { Address } from '../schemas';

const person = (name: string, domain: string): Address => ({
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@${domain}`,
});
const colleague = (name: string) => person(name, 'harborline.example');
const friend = (name: string) => person(name, 'postbox.example');

/** Everyone here is made up, and .example domains can't receive mail. */
export const people = {
  sarah: colleague('Sarah Chen'),
  marcus: colleague('Marcus Webb'),
  priya: colleague('Priya Nair'),
  tom: colleague('Tom Okafor'),
  elena: colleague('Elena Petrova'),
  dana: colleague('Dana Whitfield'),
  mei: colleague('Mei Tanaka'),
  omar: colleague('Omar Haddad'),
  grace: colleague('Grace Holloway'),
  jonas: { name: 'Jonas Lindqvist', email: 'jonas@fjordfreight.example' },
  kate: { name: 'Kate Moreau', email: 'kate@brightwater.example' },
  ravi: { name: 'Ravi Shah', email: 'ravi@shahcatering.example' },
  rosa: friend('Rosa Rivera'),
  nina: friend('Nina Rivera'),
  ben: friend('Ben Adler'),
  paul: { name: 'Paul Grady', email: 'paul@gradyproperties.example' },
} satisfies Record<string, Address>;

export const senders = {
  trackline: { name: 'Trackline', email: 'notify@trackline.example' },
  security: { name: 'Harborline IT', email: 'no-reply@harborline.example' },
  cloudforge: { name: 'CloudForge Billing', email: 'billing@cloudforge.example' },
  freightWeekly: { name: 'Freight Weekly', email: 'news@freightweekly.example' },
  kernelNotes: { name: 'Kernel Notes', email: 'editor@kernelnotes.example' },
  dentist: { name: 'Maple Street Dental', email: 'appointments@maplestreetdental.example' },
  skylark: { name: 'Skylark Air', email: 'bookings@skylark.example' },
  northstar: { name: 'Northstar Coffee', email: 'orders@northstar.example' },
  paperRoute: { name: 'Paper Route', email: 'hello@paperroute.example' },
  slowKitchen: { name: 'Slow Kitchen', email: 'letters@slowkitchen.example' },
  bikes: { name: 'Spoke & Gear', email: 'workshop@spokeandgear.example' },
  insurance: { name: 'Fairhaven Insurance', email: 'service@fairhaven.example' },
  library: { name: 'Eastside Library', email: 'notices@eastsidelibrary.example' },
  bank: { name: 'Tidewater Bank', email: 'statements@tidewater.example' },
  nameplate: { name: 'Nameplate Domains', email: 'renewals@nameplate.example' },
  parcel: { name: 'Parcel Desk', email: 'claims@parcel-desk-winner.example' },
} satisfies Record<string, Address>;
