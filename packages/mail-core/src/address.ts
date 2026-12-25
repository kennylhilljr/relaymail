import { RecipientSchema, type Address } from './schemas';

/** Splits on commas and semicolons that are not inside quotes or angle brackets. */
function splitList(input: string): string[] {
  return input.match(/(?:"[^"]*"|<[^<>]*>|[^,;"<])+/g) ?? [];
}

/** Reads what people type or paste into a recipient field. Entries that are not addresses go to `invalid`. */
export function parseAddressList(input: string): { valid: Address[]; invalid: string[] } {
  const valid: Address[] = [];
  const invalid: string[] = [];
  for (const part of splitList(input)) {
    const text = part.trim();
    if (!text) continue;
    const named = /^"?([^"<]*)(?:"\s*)?<([^>]+)>$/.exec(text);
    const candidate = named
      ? { name: (named[1] ?? '').trim(), email: (named[2] ?? '').trim() }
      : { name: '', email: text };
    const parsed = RecipientSchema.safeParse(candidate);
    if (parsed.success) valid.push(parsed.data);
    else invalid.push(text);
  }
  return { valid, invalid };
}

export function formatAddress({ name, email }: Address): string {
  if (!name) return email;
  return /[",;<>@]/.test(name) ? `"${name.replaceAll('"', '')}" <${email}>` : `${name} <${email}>`;
}

/** What to call somebody. A name with an address in it may claim to be someone else, so the real one replaces it. */
export function displayName({ name, email }: Address): string {
  // What people see of it. Some characters are invisible, and some look like others.
  const seen = name
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .trim();
  // A bracket in front of the sign means that it is only a handle, as in "Ana (@ana)".
  if (email && /[^\s\p{Ps}]@\S/u.test(seen)) return email;
  return seen ? name : (email.split('@')[0] ?? email);
}
