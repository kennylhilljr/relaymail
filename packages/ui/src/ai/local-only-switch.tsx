import { useRuntime } from '../app/runtime-context';
import { Switch } from '../components/ui/switch';
import { useAi } from '../state/ai';

export function LocalOnlySwitch() {
  const { actions } = useRuntime();
  const isOn = useAi((ai) => ai.policy.localOnly);
  return (
    <Switch
      aria-label="Local-Only Mode"
      checked={isOn}
      onCheckedChange={(next) => void actions.setLocalOnly(next)}
    />
  );
}
