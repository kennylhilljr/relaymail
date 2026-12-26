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
  expect(note.getState()).toMatchObject({ text: 'Mine too', status: 'conflict', error: 'Changed.' });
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
  await deleted.leave(() => Promise.resolve(true));
  deleted.close();
  await vi.runAllTimersAsync();
  expect(save).toHaveBeenCalledTimes(1);
  expect(onLost).toHaveBeenCalledTimes(1);
});

it('takes the last words along when a note moves, and goes on saving when that fails', async () => {
  let finish = (_hasWorked: boolean) => {};
  const work = vi.fn((_text: string) => new Promise<boolean>((resolve) => (finish = resolve)));
  const note = open();
  note.change('One two');
  const moving = note.leave(work);
  void note.leave(work);
  await vi.runAllTimersAsync();
  // Whatever arrived now would be lost with the note.
  note.change('One two three');
  expect(work.mock.calls).toEqual([['One two']]);
  expect(note.getState()).toMatchObject({ text: 'One two', isLeaving: true });
  expect(save).not.toHaveBeenCalled();
  finish(false);
  await moving;
  await vi.runAllTimersAsync();
  expect(save.mock.calls).toEqual([['One two', 'One']]);
  expect(note.getState()).toMatchObject({ status: 'saved', isLeaving: false });
});

it('puts the user’s text back over the other version, also when it is the one they started with', async () => {
  save.mockRejectedValueOnce(new ChangeRejectedError('Changed.'));
  const note = open();
  note.change('Mine');
  await vi.runAllTimersAsync();
  note.change('One');
  await note.keepMine('Theirs');
  expect(save.mock.calls[1]).toEqual(['One', 'Theirs']);
  expect(note.getState().status).toBe('saved');
});
