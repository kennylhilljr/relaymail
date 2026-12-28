import type { MailServer } from '@relaymail/platform';

/** What an email address says about the servers behind it. */
export interface ImapPreset {
  /** Null when these are only the usual names for the address, which may be wrong. */
  provider: string | null;
  imap: MailServer;
  smtp: MailServer;
  /** Which password works, and what has to be switched on first. */
  hint: string;
  /** No password works there. People have to sign in on the provider's own page. */
  signInOnly?: boolean;
}

const tls = (host: string, port: number): MailServer => ({ host, port, security: 'tls' });
const startTls = (host: string, port: number): MailServer => ({ host, port, security: 'starttls' });

/** Taken from the help pages that docs/accounts.md links to. */
const PRESETS: readonly (ImapPreset & { domains: RegExp })[] = [
  {
    provider: 'Gmail',
    domains: /^(gmail|googlemail)\.com$/,
    imap: tls('imap.gmail.com', 993),
    smtp: tls('smtp.gmail.com', 465),
    hint: 'Google wants an app password here, not your usual one. Turn on 2-Step Verification, then make one at myaccount.google.com/apppasswords.',
  },
  {
    provider: 'Outlook',
    domains: /^((outlook|hotmail|live)\.[a-z.]+|msn\.com)$/,
    imap: tls('outlook.office365.com', 993),
    smtp: startTls('smtp-mail.outlook.com', 587),
    hint: 'Microsoft doesn’t let mail apps in with a password. Use the Outlook sign-in above.',
    signInOnly: true,
  },
  {
    provider: 'iCloud Mail',
    domains: /^(icloud|me|mac)\.com$/,
    imap: tls('imap.mail.me.com', 993),
    smtp: startTls('smtp.mail.me.com', 587),
    hint: 'Apple wants an app-specific password here. Make one at account.apple.com under Sign-In and Security.',
  },
  {
    provider: 'Yahoo Mail',
    domains: /^(yahoo\.(?!co\.jp$)[a-z.]+|ymail\.com|rocketmail\.com)$/,
    imap: tls('imap.mail.yahoo.com', 993),
    smtp: tls('smtp.mail.yahoo.com', 465),
    hint: 'Yahoo wants an app password here. Make one on its Account Security page.',
  },
  {
    provider: 'Fastmail',
    domains: /^fastmail\.(com|fm)$/,
    imap: tls('imap.fastmail.com', 993),
    smtp: tls('smtp.fastmail.com', 465),
    hint: 'Fastmail wants an app password here. Its Basic plan has no IMAP.',
  },
  {
    provider: 'Zoho Mail',
    domains: /^zoho(mail)?\.com$/,
    imap: tls('imap.zoho.com', 993),
    smtp: tls('smtp.zoho.com', 465),
    hint: 'Switch on IMAP in the settings of Zoho Mail first. With two-factor sign-in you also need an app password.',
  },
  {
    provider: 'GMX',
    domains: /^gmx\.com$/,
    imap: tls('imap.gmx.com', 993),
    smtp: tls('mail.gmx.com', 465),
    hint: 'Switch on POP3 and IMAP in the settings of GMX first.',
  },
  {
    provider: 'GMX',
    domains: /^gmx\.(net|de|at|ch)$/,
    imap: tls('imap.gmx.net', 993),
    smtp: tls('mail.gmx.net', 465),
    hint: 'Switch on POP3 and IMAP in the settings of GMX first.',
  },
  {
    provider: 'WEB.DE',
    domains: /^web\.de$/,
    imap: tls('imap.web.de', 993),
    smtp: tls('smtp.web.de', 465),
    hint: 'Switch on POP3 and IMAP in the settings of WEB.DE first.',
  },
  {
    provider: 'mail.com',
    domains: /^mail\.com$/,
    imap: tls('imap.mail.com', 993),
    smtp: tls('smtp.mail.com', 465),
    hint: 'Only Premium members of mail.com can use IMAP, and it has to be switched on in the settings there first.',
  },
  {
    provider: 'Proton Mail',
    domains: /^(proton\.me|protonmail\.(com|ch)|pm\.me)$/,
    imap: startTls('127.0.0.1', 1143),
    smtp: startTls('127.0.0.1', 1025),
    hint: 'Proton Mail Bridge has to run on the same computer as the RelayMail server. Use the password that Bridge shows, which isn’t the one for your Proton account.',
  },
];

/** Finds the servers for an address. Null as long as the address isn't complete. */
export function findPreset(email: string): ImapPreset | null {
  const domain = /^[^@\s]+@([^@\s]+\.[^@\s.]{2,})$/.exec(email.trim().toLowerCase())?.[1];
  if (!domain) return null;
  return (
    PRESETS.find(({ domains }) => domains.test(domain)) ?? {
      provider: null,
      imap: tls(`imap.${domain}`, 993),
      smtp: tls(`smtp.${domain}`, 465),
      hint: 'These are the usual names for this address. If they don’t work, look for IMAP on the help pages of your provider.',
    }
  );
}
