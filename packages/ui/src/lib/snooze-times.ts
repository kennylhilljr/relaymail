function at(day: Date, daysLater: number, hour: number): number {
  const date = new Date(day);
  date.setDate(date.getDate() + daysLater);
  return date.setHours(hour, 0, 0, 0);
}

export interface TimeChoice {
  label: string;
  time: number;
}

/** Moments people usually put something off to, used for Snooze and for Schedule Send. */
export function laterTimes(now: number): TimeChoice[] {
  const today = new Date(now);
  const weekday = today.getDay();
  const thisEvening = at(today, 0, 18);
  const choices: TimeChoice[] = [];
  // An hour's notice at least, or "this evening" would come right back.
  if (thisEvening - now > 3_600_000) choices.push({ label: 'This evening', time: thisEvening });
  choices.push({ label: 'Tomorrow morning', time: at(today, 1, 8) });
  if (weekday >= 1 && weekday <= 4) choices.push({ label: 'This weekend', time: at(today, 6 - weekday, 9) });
  choices.push({ label: 'Next week', time: at(today, (8 - weekday) % 7 || 7, 8) });
  return choices;
}
