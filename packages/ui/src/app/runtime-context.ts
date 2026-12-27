import { createContext, use } from 'react';
import type { Runtime } from './runtime';

export const RuntimeContext = createContext<Runtime | null>(null);

export function useRuntime(): Runtime {
  const runtime = use(RuntimeContext);
  if (!runtime) throw new Error('useRuntime needs to be inside <App>');
  return runtime;
}
