import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useCollection } from '../app/queries';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { IconButton } from '../components/ui/icon-button';
import { Segmented } from '../components/ui/segmented';
import { startOfDay } from '../lib/format';
import { useNow } from '../lib/use-now';
import { updateSettings, useSettings } from '../state/settings';
import { useUi } from '../state/ui';
import { daysInView, stepDay, titleOf } from './days';
import { MonthGrid } from './month-grid';
import { TimeGrid } from './time-grid';

const goToDay = (planDay: number | null) => useUi.setState({ planDay });

const openDay = (day: number) => {
  goToDay(day);
  updateSettings({ calendarView: 'day' });
};

/** The whole calendar. It shows the day that is chosen in the small one, and the other way around. */
export function CalendarPage() {
  const { actions } = useRuntime();
  const view = useSettings((settings) => settings.calendarView);
  const events = useCollection('events');
  const tasks = useCollection('tasks');
  const today = startOfDay(useNow());
  const day = useUi((ui) => ui.planDay) ?? today;
  const days = daysInView(view, day);
  const props = { days, events, tasks, onOpenDay: openDay };
  return (
    <section aria-label="Calendar" className="flex h-full min-w-0 flex-col select-none">
      <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b py-1.5 pr-3 pl-4">
        <h1 aria-live="polite" className="mr-2 truncate text-sm font-semibold">
          {titleOf(view, day)}
        </h1>
        <IconButton size="icon-sm" label={`Previous ${view}`} onClick={() => goToDay(stepDay(view, day, -1))}>
          <ChevronLeft />
        </IconButton>
        <IconButton size="icon-sm" label={`Next ${view}`} onClick={() => goToDay(stepDay(view, day, 1))}>
          <ChevronRight />
        </IconButton>
        <Button size="sm" variant="outline" className="ml-1" onClick={() => goToDay(null)}>
          Today
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            label="Calendar view"
            value={view}
            onValueChange={(calendarView) => updateSettings({ calendarView })}
            options={[
              { value: 'month', label: 'Month' },
              { value: 'week', label: 'Week' },
              { value: 'day', label: 'Day' },
            ]}
          />
          <Button size="sm" onClick={() => actions.planEvent()}>
            <Plus aria-hidden /> New event
          </Button>
        </div>
      </header>
      {view === 'month' ? <MonthGrid {...props} day={day} /> : <TimeGrid key={view} {...props} />}
    </section>
  );
}
