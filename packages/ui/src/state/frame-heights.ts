import { create } from 'zustand';

/** How high mail frames are, by their id. They stay here, so mail that is opened again takes its space right away. */
export const useFrameHeights = create<Readonly<Record<string, number>>>()(() => ({}));
