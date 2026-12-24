import { X } from 'lucide-react';
import { useRuntime } from '../app/runtime-context';
import { Select } from '../components/ui/input';
import { Slider } from '../components/ui/slider';
import { Switch } from '../components/ui/switch';
import { UNDO_SECONDS, updateSettings, useSettings } from '../state/settings';
import { SettingsRow, SettingsSection } from './settings-parts';

/** Combinations that neither macOS nor common apps use. */
const QUICK_COMPOSE = {
  'Ctrl+Alt+M': '⌃ ⌥ M',
  'Ctrl+Alt+Space': '⌃ ⌥ Space',
  'Cmd+Shift+Alt+M': '⌘ ⇧ ⌥ M',
};

export function MailPage() {
  const { platform } = useRuntime();
  const settings = useSettings();
  const { trustedSenders, undoSeconds } = settings;

  const changeNotifications = (on: boolean) => {
    updateSettings({ notifications: on });
    // The first one also makes the system ask for permission.
    if (on) void platform.notify({ title: 'Notifications are on', body: 'New mail will show up like this.' });
  };
  return (
    <>
      <SettingsSection title="Inbox">
        <SettingsRow
          label="Focused and Other"
          hint="Keeps newsletters, receipts and other automated mail out of the main list."
        >
          <Switch
            aria-label="Focused and Other"
            checked={settings.splitInbox}
            onCheckedChange={(splitInbox) => updateSettings({ splitInbox })}
          />
        </SettingsRow>
        <SettingsRow label="Notifications for new mail">
          <Switch
            aria-label="Notifications for new mail"
            checked={settings.notifications}
            onCheckedChange={changeNotifications}
          />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Sending">
        <SettingsRow label="Undo Send" hint="How long a message waits, so you can still take it back.">
          <div className="flex items-center gap-3">
            <Slider
              label="Seconds to undo"
              min={UNDO_SECONDS.min}
              max={UNDO_SECONDS.max}
              value={undoSeconds}
              onValueChange={(next) => updateSettings({ undoSeconds: next })}
            />
            <span className="w-16 text-right tabular-nums">{undoSeconds} sec</span>
          </div>
        </SettingsRow>
        {platform.setQuickComposeShortcut && (
          <SettingsRow label="Write from anywhere" hint="Opens a new message, whichever app you are in.">
            <Select
              aria-label="Write from anywhere"
              value={settings.quickCompose ?? ''}
              onChange={(event) => updateSettings({ quickCompose: event.target.value || null })}
            >
              {Object.entries(QUICK_COMPOSE).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="">Off</option>
            </Select>
          </SettingsRow>
        )}
      </SettingsSection>
      <SettingsSection title="Privacy">
        <SettingsRow
          label="Pictures from the internet"
          hint="Loading them tells the sender when and where you opened a message. Hidden tracking pixels are always removed."
        >
          <Select
            aria-label="Pictures from the internet"
            value={settings.remoteImages}
            onChange={(event) =>
              updateSettings({ remoteImages: event.target.value === 'show' ? 'show' : 'ask' })
            }
          >
            <option value="ask">Ask first</option>
            <option value="show">Always show</option>
          </Select>
        </SettingsRow>
        {trustedSenders.length > 0 && (
          <div className="py-2.5">
            <div className="font-medium">Senders whose pictures always load</div>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {trustedSenders.map((sender) => (
                <li
                  key={sender}
                  className="flex h-6 items-center gap-1 rounded-full border bg-muted pr-1 pl-2.5 text-xs"
                >
                  {sender}
                  <button
                    type="button"
                    aria-label={`Remove ${sender}`}
                    className="grid size-4 place-items-center rounded-full hover:bg-accent"
                    onClick={() =>
                      updateSettings({ trustedSenders: trustedSenders.filter((other) => other !== sender) })
                    }
                  >
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SettingsSection>
    </>
  );
}
