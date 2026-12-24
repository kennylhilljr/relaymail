import { eventKey, keyIsTaken } from '../lib/keys';
import { useUi } from '../state/ui';
import { COMMANDS, type Command } from './commands';

const SEQUENCE_TIMEOUT = 1000;

/** The key works on a character that isn't finished, for example in Japanese. Safari only says so with code 229. */
const isComposing = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229;

/** Turns key presses into commands, including sequences such as "g i". */
export function createShortcutHandler(run: (command: Command) => void): (event: KeyboardEvent) => void {
  let started = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  return (event) => {
    const key = event.defaultPrevented || isComposing(event) ? null : eventKey(event);
    if (key === null || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return;
    const pressed = started + key;
    started = '';
    clearTimeout(timer);

    const taken = keyIsTaken(event);
    const ui = useUi.getState();
    const command = COMMANDS.find(
      ({ keys, whileTyping, when }) =>
        keys?.includes(pressed) && (!taken || whileTyping) && (when === undefined || when(ui)),
    );
    if (command) {
      event.preventDefault();
      // Holding "e" must not archive the whole inbox.
      if (!event.repeat || command.repeats) run(command);
      return;
    }
    if (taken) return;
    if (COMMANDS.some(({ keys }) => keys?.some((shortcut) => shortcut.startsWith(`${pressed} `)))) {
      started = `${pressed} `;
      timer = setTimeout(() => (started = ''), SEQUENCE_TIMEOUT);
    }
  };
}
