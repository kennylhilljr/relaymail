import type { Length, Tone } from '@relaymail/ai-core';

export const TONE_OPTIONS: readonly { value: Tone; label: string }[] = [
  { value: 'concise', label: 'Concise' },
  { value: 'warm', label: 'Warm' },
  { value: 'formal', label: 'Formal' },
  { value: 'direct', label: 'Direct' },
];

export const LENGTH_OPTIONS: readonly { value: Length; label: string }[] = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'long', label: 'Long' },
];
