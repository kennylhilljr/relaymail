export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const NAMES: Record<string, string> = {
  mod: isMac ? '⌘' : 'Ctrl',
  shift: isMac ? '⇧' : 'Shift',
  Enter: '↵',
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
};

/** The keys to draw for a shortcut: 'mod+k' gives ⌘ K, and 'U' gives ⇧ U. */
export function keyCaps(shortcut: string): string[] {
  return shortcut
    .split(' ')
    .flatMap((press) => press.split('+'))
    .flatMap((key) => (/^[A-Z]$/.test(key) ? [NAMES.shift ?? '', key] : [NAMES[key] ?? key.toUpperCase()]));
}

/**
 * Names a key press the way the registry writes it. Symbols are matched by the character they produce, so '#'
 * and '/' work on every keyboard layout.
 */
export function eventKey(event: KeyboardEvent): string | null {
  // AltGr arrives as Ctrl+Alt on Windows and only types a character.
  const mod = isMac ? event.metaKey : event.ctrlKey && !event.altKey;
  if (isMac ? event.ctrlKey : event.metaKey) return null;
  let key = event.key;
  // Caps Lock changes the character but not what the user meant.
  if (/^[a-z]$/i.test(key)) key = event.shiftKey && !mod ? key.toUpperCase() : key.toLowerCase();
  return `${mod ? 'mod+' : ''}${mod && event.shiftKey ? 'shift+' : ''}${key}`;
}

/** The key works on a character that isn't finished, for example in Japanese. Safari only says so with code 229. */
export const isComposing = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229;

const TEXT_FIELDS =
  'input:not([type=checkbox], [type=radio], [type=button], [type=range]), textarea, select, [contenteditable]:not([contenteditable=false])';
/** These have keyboard behavior of their own. */
const WIDGETS = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-shortcuts=off]';
const CONTROLS = 'button, a[href], summary, [role=button], [role=radio], [role=tab], [role=separator]';
/** Still on screen, and still holding the focus, while it fades out. The next key is meant for the app. */
const CLOSING = '[role=dialog][data-state=closed], [role=menu][data-state=closed]';

function isInside(event: KeyboardEvent, selector: string): boolean {
  // Elements in a mail frame belong to another window, so `instanceof Element` is false for them.
  const target = event.target as Partial<Element> | null;
  return Boolean(target?.closest?.(selector) ?? event.view?.frameElement?.closest(selector));
}

/** True when a plain key belongs to whatever has the focus and must not run a command. */
export function keyIsTaken(event: KeyboardEvent): boolean {
  if (isInside(event, CLOSING)) return false;
  if (isInside(event, TEXT_FIELDS) || isInside(event, WIDGETS)) return true;
  // While a message or a panel has the focus, the arrow keys scroll it.
  if (event.key.startsWith('Arrow')) {
    return event.target !== document.body && !isInside(event, '[role=grid]');
  }
  return (event.key === 'Enter' || event.key === ' ') && isInside(event, CONTROLS);
}
