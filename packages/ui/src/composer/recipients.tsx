import {
  displayName,
  formatAddress,
  parseAddressList,
  RecipientSchema,
  type Address,
} from '@relaymail/mail-core';
import { X } from 'lucide-react';
import { useId, useMemo, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useMyEmails, useThreads } from '../app/queries';
import { cn } from '../lib/cn';
import { listContacts, matchContacts } from './contacts';

interface RecipientsProps {
  label: string;
  value: readonly Address[];
  onChange: (value: Address[]) => void;
  autoFocus?: boolean;
  /** Shown at the end of the line. */
  children?: ReactNode;
}

const keyOf = ({ email }: Address) => email.toLowerCase();

/** An address field that suggests people from the user's mail. */
export function Recipients({ label, value, onChange, autoFocus = false, children }: RecipientsProps) {
  const listId = useId();
  const threads = useThreads();
  const mine = useMyEmails();
  const [text, setText] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const contacts = useMemo(() => listContacts(threads, mine), [threads, mine]);
  const taken = new Set(value.map(keyOf));
  const matches = isOpen ? matchContacts(contacts, text, taken) : [];

  const add = (addresses: readonly Address[]) => {
    const added = new Map(addresses.map((address) => [keyOf(address), address]));
    for (const key of taken) added.delete(key);
    if (added.size > 0) onChange([...value, ...added.values()]);
    setText('');
    setIsOpen(false);
  };
  /** Takes over what was typed. Something that is no address becomes a red entry, so it can't get lost. */
  const commit = (typed: string) => {
    const { valid, invalid } = parseAddressList(typed);
    add([
      ...valid.map((address) =>
        address.name ? address : (contacts.find((contact) => keyOf(contact) === keyOf(address)) ?? address),
      ),
      ...invalid.map((email) => ({ name: '', email })),
    ]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === 'Backspace' && text === '') {
      if (value.length > 0) onChange(value.slice(0, -1));
    } else if (matches.length > 0 && (key === 'ArrowDown' || key === 'ArrowUp')) {
      event.preventDefault();
      setIndex((index + (key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
    } else if (matches.length > 0 && key === 'Escape') {
      // Only closes the suggestions, not the whole composer.
      event.preventDefault();
      setIsOpen(false);
    } else if (text.trim() !== '' && ['Enter', 'Tab', ',', ';'].includes(key)) {
      // Cmd+Enter goes on to send the message.
      if (!event.metaKey && !event.ctrlKey) event.preventDefault();
      const match = matches[index];
      const isComplete = parseAddressList(text).valid.length > 0;
      if (match && !isComplete && (key === 'Enter' || key === 'Tab')) add([match]);
      else commit(text);
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text/plain');
    if (text !== '' || parseAddressList(pasted).valid.length === 0) return;
    event.preventDefault();
    commit(pasted.replace(/\s*\n\s*/g, ', '));
  };

  return (
    <div className="relative flex items-start gap-2 border-b px-4 py-1.5">
      <label htmlFor={`${listId}-input`} className="w-9 shrink-0 leading-6 text-muted-foreground">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {value.map((address) => {
          const isValid = RecipientSchema.safeParse(address).success;
          const label = address.name ? displayName(address) : address.email;
          return (
            <span
              key={keyOf(address)}
              title={isValid ? formatAddress(address) : 'This is not an email address'}
              className={cn(
                'inline-flex h-6 max-w-full items-center gap-1 rounded-full border bg-muted pr-1 pl-2.5 text-xs',
                !isValid && 'border-destructive bg-transparent text-destructive',
              )}
            >
              <span className="truncate">{label}</span>
              <button
                type="button"
                aria-label={`Remove ${label}`}
                onClick={() => onChange(value.filter((other) => other !== address))}
                className="grid size-4 shrink-0 place-items-center rounded-full hover:bg-accent"
              >
                <X className="size-3" />
              </button>
            </span>
          );
        })}
        <input
          id={`${listId}-input`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={matches.length > 0}
          aria-controls={listId}
          aria-activedescendant={matches[index] ? `${listId}-${index}` : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setIndex(0);
            setIsOpen(true);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => (text.trim() === '' ? setIsOpen(false) : commit(text))}
          className="h-6 min-w-32 flex-1 bg-transparent outline-none"
        />
      </div>
      {children}
      {matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          className="absolute top-full left-14 z-20 -mt-0.5 w-80 max-w-[calc(100%-4.5rem)] rounded-lg border bg-popover p-1 shadow-lg"
        >
          {matches.map((contact, position) => (
            <li
              key={contact.email}
              id={`${listId}-${position}`}
              role="option"
              aria-selected={position === index}
              // Keeps the focus in the field.
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setIndex(position)}
              onClick={() => add([contact])}
              className={cn('rounded-[5px] px-2 py-1', position === index && 'bg-accent')}
            >
              <span className="block truncate font-medium">{contact.name || contact.email}</span>
              {contact.name && (
                <span className="block truncate text-xs text-muted-foreground">{contact.email}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
