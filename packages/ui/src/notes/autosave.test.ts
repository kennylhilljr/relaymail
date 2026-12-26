import { ChangeRejectedError } from '@relaymail/mail-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Autosave } from './autosave';

const save = vi.fn<(text: string, base: string) => Promise<string>>();
const onLost = vi.fn<(text: string) => void>();
const open = (text = 'One') => new Autosave(text, { save, onLost });

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset().mockImplementation((text) => Promise.resolve(text));
  onLost.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

it('saves once after a pause, and says what the text was made from', async () => {
  const note = open();
  for (const text of ['One t', 'One tw', 'One two']) note.change(text);
  await vi.runAllTimersAsync();
  note.change('One two three');
  await vi.runAllTimersAsync();
  expect(save.mock.calls).toEqual([
    ['One two', 'One'],
    ['One two three', 'One two'],
  ]);
  expect(note.getState().status).toBe('saved');
});

it('goes on with what was typed while it was saving', async () => {
  let finish = (_text: string) => {};
  save.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  const note = open();
  note.change('A');
  await vi.runAllTimersAsync();
  note.change('AB');
  await vi.runAllTimersAsync();
  expect(save).toHaveBeenCalledTimes(1);
  // Notes has tidied it up, but the user keeps what they typed.
  finish('A.');
  await vi.runAllTimersAsync();
  expect(save.mock.calls[1]).toEqual(['AB', 'A.']);
  expect(note.getState().text).toBe('AB');
});

it('shows a newer version only when nothing is lost by it', async () => {
  const note = open();
  note.receive('From the phone');
  expect(note.getState().text).toBe('From the phone');
  note.change('Mine');
  note.receive('From the phone again');
  expect(note.getState().text).toBe('Mine');
  await vi.runAllTimersAsync();
  expect(save.mock.calls).toEqual([['Mine', 'From the phone']]);
});

it('stops at a conflict until the user has chosen', async () => {
  save.mockRejectedValueOnce(new ChangeRejectedError('Changed.'));
  const note = open();
  note.change('Mine');
  await vi.runAllTimersAsync();
  note.change('Mine too');
  await vi.runAllTimersAsync();
  expect(note.getState()).toEqual({ text: 'Mine too', status: 'conflict', error: 'Changed.' });
  expect(save).toHaveBeenCalledTimes(1);
  await note.keepMine('Theirs');
  expect(save.mock.calls[1]).toEqual(['Mine too', 'Theirs']);
});

it('hands over what can no longer be saved, and nothing of a deleted note', async () => {
  save.mockRejectedValue(new Error('No server.'));
  const note = open();
  note.change('Important');
  note.close();
  await vi.runAllTimersAsync();
  expect(onLost).toHaveBeenCalledExactlyOnceWith('Important');

  const deleted = open();
  deleted.change('Gone');
  deleted.cancel();
  deleted.close();
  await vi.runAllTimersAsync();
  expect(save).toHaveBeenCalledTimes(1);
  expect(onLost).toHaveBeenCalledTimes(1);
});
