export type Log = (event: string, details?: Readonly<Record<string, string | number>>) => void;

/** Writes one line. Pass only names and codes, because messages and errors can hold mail, addresses or keys. */
export const log: Log = (event, details = {}) => {
  const text = Object.entries(details).map(([key, value]) => ` ${key}=${value}`);
  process.stdout.write(`${new Date().toISOString()} ${event}${text.join('')}\n`);
};
