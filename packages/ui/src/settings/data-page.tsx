import { useState } from 'react';
import { useRuntime } from '../app/runtime-context';
import { Button } from '../components/ui/button';
import { SettingsRow, SettingsSection } from './settings-parts';

export function DataPage() {
  const { engine, platform } = useRuntime();
  const [isAsking, setIsAsking] = useState(false);
  const startOver = async () => {
    await engine.store.clear();
    location.reload();
  };
  return (
    <SettingsSection>
      <SettingsRow
        label="Where your mail is"
        hint={
          platform.kind === 'macos'
            ? 'In a database in your Library folder, so you can read it offline. It is not encrypted beyond what FileVault does for the whole disk.'
            : 'In this browser’s storage, so you can read it offline. It is not encrypted beyond what your computer does for the whole disk.'
        }
      >
        {null}
      </SettingsRow>
      <SettingsRow
        label="Start over"
        hint="Deletes all mail, drafts, tasks and settings stored here, and brings the demo mailbox back. Mail on a server is not touched."
      >
        {isAsking ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setIsAsking(false)}>
              Cancel
            </Button>
            <Button onClick={() => void startOver()}>Delete everything here</Button>
          </div>
        ) : (
          <Button variant="outline" onClick={() => setIsAsking(true)}>
            Start over…
          </Button>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}
