import { Monitor, Moon, PanelBottom, PanelRight, Rows3, Sun } from 'lucide-react';
import { Segmented } from '../components/ui/segmented';
import { updateSettings, useSettings } from '../state/settings';
import { SettingsRow, SettingsSection } from './settings-parts';

export function AppearancePage() {
  const { theme, readingPane, density } = useSettings();
  return (
    <SettingsSection>
      <SettingsRow label="Theme">
        <Segmented
          label="Theme"
          value={theme}
          onValueChange={(next) => updateSettings({ theme: next })}
          options={[
            { value: 'system', label: 'System', icon: Monitor },
            { value: 'light', label: 'Light', icon: Sun },
            { value: 'dark', label: 'Dark', icon: Moon },
          ]}
        />
      </SettingsRow>
      <SettingsRow label="Reading pane" hint="Off opens a conversation in place of the list, like Gmail.">
        <Segmented
          label="Reading pane"
          value={readingPane}
          onValueChange={(next) => updateSettings({ readingPane: next })}
          options={[
            { value: 'right', label: 'Right', icon: PanelRight },
            { value: 'bottom', label: 'Bottom', icon: PanelBottom },
            { value: 'off', label: 'Off', icon: Rows3 },
          ]}
        />
      </SettingsRow>
      <SettingsRow label="Row height">
        <Segmented
          label="Row height"
          value={density}
          onValueChange={(next) => updateSettings({ density: next })}
          options={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'compact', label: 'Compact' },
          ]}
        />
      </SettingsRow>
    </SettingsSection>
  );
}
