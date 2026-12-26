import { expect, it } from 'vitest';
import { textOfDraft, withNewText } from './draft-text';

const SIGNATURE = '<p>Alex Rivera</p>';

it('keeps the address of a link when only the text goes to a model', () => {
  const html = `<p>See <a href="https://example.com/plan">our plan</a> or <a href="https://example.com">example.com</a>, or write to <a href="mailto:kate@example.com">Kate</a>.</p>${SIGNATURE}`;
  expect(textOfDraft(html, SIGNATURE)).toBe(
    'See our plan (https://example.com/plan) or example.com, or write to Kate (kate@example.com).',
  );
});

it('replaces what the user wrote, and leaves pictures and the signature', () => {
  const html = `<p>Look: <img src="cid:one" alt="Chart"></p>${SIGNATURE}`;
  const next = withNewText(html, 'Hi Kate,\n\nhere it is.', SIGNATURE);
  expect(next).toBe(`<p>Hi Kate,</p><p>here it is.</p><p><img src="cid:one" alt="Chart"></p>${SIGNATURE}`);
  expect(withNewText('<p>Yes</p>', 'No', '')).toBe('<p>No</p>');
});
