import type { Color } from '../schemas';

/** Where each theme color ends on the color wheel, in degrees. */
const HUES: readonly (readonly [end: number, color: Color])[] = [
  [15, 'red'],
  [38, 'orange'],
  [65, 'amber'],
  [155, 'green'],
  [195, 'teal'],
  [250, 'blue'],
  [290, 'violet'],
  [345, 'pink'],
  [360, 'red'],
];

/** Finds the theme color that comes closest to a provider's own, given as #rrggbb. */
export function nearestColor(hex: string): Color {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  if (!(chroma > 38)) return 'gray';
  const sixths =
    max === red
      ? ((green - blue) / chroma + 6) % 6
      : max === green
        ? (blue - red) / chroma + 2
        : (red - green) / chroma + 4;
  return HUES.find(([end]) => sixths * 60 < end)?.[1] ?? 'red';
}
