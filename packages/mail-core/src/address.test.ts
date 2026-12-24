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

it('falls back to the mailbox name', () => {
  expect(displayName({ name: '', email: 'ana@example.com' })).toBe('ana');
});
