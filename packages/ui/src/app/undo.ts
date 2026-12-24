import { toast } from 'sonner';
import { useUi } from '../state/ui';

/** Says what happened and lets the user take it back, from the message or with the undo shortcut. */
export function offerUndo(text: string, undo: () => Promise<unknown>): void {
  const run = async () => {
    if (useUi.getState().undo === run) useUi.setState({ undo: null });
    toast.dismiss(id);
    await undo();
  };
  const id = toast(text, { action: { label: 'Undo', onClick: () => void run() } });
  useUi.setState({ undo: run });
}
