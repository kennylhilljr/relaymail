import { useState } from 'react';
import { toInputTime } from '../lib/format';
import { useNow } from '../lib/use-now';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface TimeFormProps {
  /** Names the field for screen readers. */
  label: string;
  /** The text on the button. */
  action: string;
  onPick: (time: number) => void;
}

/** A date and time still to come. */
export function TimeForm({ label, action, onPick }: TimeFormProps) {
  const now = useNow();
  // The next full hour is a better start than an empty field.
  const [value, setValue] = useState(() => toInputTime(new Date().setMinutes(60, 0, 0)));
  const time = new Date(value).getTime();
  const isLater = time > now;
  return (
    <form
      className="flex gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (isLater) onPick(time);
      }}
    >
      <Input
        type="datetime-local"
        aria-label={label}
        value={value}
        min={toInputTime(now)}
        onChange={(event) => setValue(event.target.value)}
        className="min-w-0 flex-1"
      />
      <Button type="submit" variant="outline" disabled={!isLater}>
        {action}
      </Button>
    </form>
  );
}
