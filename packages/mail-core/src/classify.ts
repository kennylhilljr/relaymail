import type { Category, Message } from './schemas';
import { withoutQuotedReply } from './text';

const RECEIPT =
  /\b(receipt|invoice|order (confirm\w*|shipped|#)|your order|booking|payment (received|confirm\w*)|statement|renewal notice)\b/i;
const ASKS =
  /\?|\b(could|can|would|will) you\b|\b(please (send|confirm|let|check|reply)|let me know|need your|need (\w+ ){0,3}from you)\b/i;
const NEWSLETTER = /\b(unsubscribe|read online|view (this email )?in (your )?browser)\b/i;

/**
 * Sorts a thread without AI, from its headers and wording. `messages` must be in date order.
 * AI triage and the user can both overrule the result.
 */
export function classify(
  messages: readonly Message[],
  myEmail: string,
): { category: Category; focused: boolean } {
  const mine = (email: string) => email.toLowerCase() === myEmail.toLowerCase();
  const latest = messages.at(-1);
  if (!latest || mine(latest.from.email)) return { category: 'fyi', focused: true };
  if (RECEIPT.test(latest.subject) && (latest.bulk || latest.attachments.length > 0)) {
    return { category: 'receipt', focused: false };
  }
  // Sign-in notices, reminders and tickets are sent by machines too, but nobody subscribed to them.
  if (latest.bulk) return { category: NEWSLETTER.test(latest.text) ? 'newsletter' : 'fyi', focused: false };

  const toMe = latest.to.some((address) => mine(address.email));
  const asks = ASKS.test(withoutQuotedReply(latest.text));
  return { category: toMe && asks ? 'needs-reply' : 'fyi', focused: true };
}
