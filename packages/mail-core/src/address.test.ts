import { describe, expect, it } from 'vitest';
import { displayName, formatAddress, parseAddressList } from './address';

describe('parseAddressList', () => {
  it('reads bare, named and quoted addresses', () => {
    const { valid, invalid } = parseAddressList(
      'ana@example.com; Sam Lee <sam@example.com>, "Ortiz, Eva" <eva@example.com>',
    );
    expect(valid).toEqual([
      { name: '', email: 'ana@example.com' },
      { name: 'Sam Lee', email: 'sam@example.com' },
      { name: 'Ortiz, Eva', email: 'eva@example.com' },
    ]);
    expect(invalid).toEqual([]);
  });

  it('keeps what it cannot read', () => {
    expect(parseAddressList('sam@, ana@example.com')).toEqual({
      valid: [{ name: '', email: 'ana@example.com' }],
      invalid: ['sam@'],
    });
  });

  it('round-trips a name that contains a comma', () => {
    const text = formatAddress({ name: 'Ortiz, Eva', email: 'eva@example.com' });
    expect(parseAddressList(text).valid).toEqual([{ name: 'Ortiz, Eva', email: 'eva@example.com' }]);
  });
});

// A busy computer can interrupt a run, so each gets three tries.
it.each([
  ['open brackets', '<'.repeat(100_000)],
  ['blanks', `a${' '.repeat(100_000)}b`],
])('reads a long run of %s quickly', { retry: 2 }, (_what, text) => {
  const startedAt = performance.now();
  expect(parseAddressList(text).valid).toEqual([]);
  expect(performance.now() - startedAt).toBeLessThan(300);
});

it.each([
  ['plainly', 'boss@company.example'],
  ['with an invisible character', 'boss\u{200b}@\u{2060}company.example'],
  ['with a wide sign', 'boss＠company.example'],
  ['with quotes', '"boss"@company.example'],
  ['with a blank before the sign', 'boss @company.example'],
  ['with a blank after the sign', 'boss@ company.example'],
])('shows the real address of somebody whose name claims another one %s', (_how, name) => {
  expect(displayName({ name, email: 'thief@evil.example' })).toBe('thief@evil.example');
});

it.each(['Ana (@ana)', 'Ana @ Acme', 'Ana @acme'])('leaves the name "%s" as it is', (name) => {
  expect(displayName({ name, email: 'ana@example.com' })).toBe(name);
});

it.each(['', '\u{200b} \u{3164}'])('falls back to the mailbox name', (name) => {
  expect(displayName({ name, email: 'ana@example.com' })).toBe('ana');
});
