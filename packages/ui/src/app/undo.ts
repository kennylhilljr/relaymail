import { toast } from 'sonner';
import { useUi } from '../state/ui';

/** Makes this what the undo shortcut takes back. The returned function does the same, and both together work once. */
export function setUndo(undo: () => Promise<unknown>): () => Promise<void> {
  let isDone = false;
  const run = async () => {
    if (isDone) return;
    isDone = true;
    if (useUi.getState().undo === run) useUi.setState({ undo: null });
    await undo();
  };
  useUi.setState({ undo: run });
  return run;
}

/** Says what happened and lets the user take it back, from the message or with the undo shortcut. */
export function offerUndo(text: string, undo: () => Promise<unknown>): void {
  const run = setUndo(async () => {
    toast.dismiss(id);
    await undo();
  });
  const id = toast(text, { action: { label: 'Undo', onClick: () => void run() } });
}
