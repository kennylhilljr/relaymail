import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUi } from '../state/ui';
import { createShortcutHandler } from './shortcuts';

const ran = vi.fn<(id: string) => void>();

beforeEach(() => {
  ran.mockClear();
  document.body.innerHTML = '';
  useUi.setState({ activeId: 'some-thread', selectedIds: new Set() });
  const onKeyDown = createShortcutHandler(({ id }) => ran(id));
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
});

function press(key: string, options: KeyboardEventInit = {}, target: Element = document.body): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
}

function add(html: string): Element {
  document.body.innerHTML = html;
  const target = document.querySelector('#target');
  if (!target) throw new Error('The markup has no #target');
  return target;
}

it.each([
  ['j', 'next'],
  ['k', 'previous'],
  ['e', 'archive'],
  ['r', 'reply'],
  ['a', 'reply-all'],
  ['f', 'forward'],
  ['c', 'compose'],
  ['s', 'snooze'],
  ['b', 'snooze'],
  ['#', 'trash'],
  ['/', 'search'],
])('%s runs "%s"', (key, command) => {
  press(key);
  expect(ran.mock.calls).toEqual([[command]]);
});

describe('while typing', () => {
  it.each([
    ['an input', '<input id="target">'],
    ['a text area', '<textarea id="target"></textarea>'],
    ['a select', '<select id="target"></select>'],
    ['rich text', '<div contenteditable="true"><p id="target">Hi</p></div>'],
    ['the composer, also on its buttons', '<div data-shortcuts="off"><button id="target"></button></div>'],
    ['a dialog', '<div role="dialog"><button id="target"></button></div>'],
  ])('letters are left alone in %s', (_where, html) => {
    const target = add(html);
    for (const key of ['j', 'e', 'c', '#', 's']) press(key, {}, target);
    expect(ran).not.toHaveBeenCalled();
  });

  it('a dialog that is fading out no longer takes keys', () => {
    press('c', {}, add('<div role="dialog" data-state="closed"><input id="target"></div>'));
    expect(ran).toHaveBeenCalledExactlyOnceWith('compose');
  });

  it('the palette still opens', () => {
    press('k', { ctrlKey: true }, add('<input id="target">'));
    expect(ran).toHaveBeenCalledExactlyOnceWith('palette');
  });

  it('a character that is still being composed is not a shortcut', () => {
    press('e', { isComposing: true });
    expect(ran).not.toHaveBeenCalled();
  });

  it('Escape drops an unfinished character first, and closes the composer after that', () => {
    const target = add('<div data-composer="draft"><textarea id="target"></textarea></div>');
    (target as HTMLTextAreaElement).focus();
    press('Escape', { isComposing: true }, target);
    press('Escape', { keyCode: 229 }, target);
    expect(ran).not.toHaveBeenCalled();
    press('Escape', {}, target);
    expect(ran).toHaveBeenCalledExactlyOnceWith('close-composer');
  });
});

it('answers nothing while several conversations are selected, because nobody would see the answer', () => {
  useUi.setState({ selectedIds: new Set(['some-thread', 'other-thread']) });
  for (const key of ['r', 'a', 'f']) press(key);
  expect(ran).not.toHaveBeenCalled();
  press('e');
  expect(ran).toHaveBeenCalledExactlyOnceWith('archive');
});

it('understands sequences', () => {
  press('g');
  press('i');
  expect(ran).toHaveBeenCalledExactlyOnceWith('go-inbox');
});

it('archives once while the key is held down, but keeps moving through the list', () => {
  press('e');
  press('e', { repeat: true });
  press('j', { repeat: true });
  press('j', { repeat: true });
  expect(ran.mock.calls.flat()).toEqual(['archive', 'next', 'next']);
});
