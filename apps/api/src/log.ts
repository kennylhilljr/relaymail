export type Log = (event: string, details?: Readonly<Record<string, string | number>>) => void;

/** Writes one line. Pass only names and codes, because messages and errors can hold mail, addresses or keys. */
export const log: Log = (event, details = {}) => {
  // Any website can put control characters into an address, and a terminal would do what they say.
  const text = Object.entries(details).map(
    ([key, value]) => ` ${key}=${String(value).replace(/\p{Cc}/gu, '?')}`,
  );
  process.stdout.write(`${new Date().toISOString()} ${event}${text.join('')}\n`);
};
