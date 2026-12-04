/**
 * The colour and size tokens the screens use.
 *
 * ADR-0008: colour plus text, never colour alone, and the screen must be usable
 * on a tablet with gloves. The site is a hot, dusty, vapour-laden outdoor plant
 * at up to about 50 C ambient, so the palette is high-contrast on a light
 * background and avoids a blue-dominant design, which washes out in sunlight.
 *
 * S-126 defines the real design tokens from the P1-26 Figma designs. These are
 * placeholders chosen to meet the contrast and touch-target criteria of S-125
 * on their own, and S-126 replaces the values here without changing the names.
 * [Confirm]
 */

/** The smallest touch target, in CSS pixels: glove-friendly (S-125 criterion 4). */
export const TOUCH_TARGET_PX = 48;

/** The width at which the metric grid becomes a tablet layout. */
export const TABLET_BREAKPOINT_PX = 768;

export const colors = {
  /** Page and panel surfaces. */
  background: '#f5f3ef',
  surface: '#ffffff',
  surfaceSunken: '#ebe7e0',
  border: '#8a8375',
  borderStrong: '#4a453c',

  /** Text. Body text on `surface` is at least 7:1 for sunlight legibility. */
  text: '#1b1916',
  textMuted: '#4a453c',
  textInverse: '#ffffff',

  /** A value that is live and good. */
  good: '#1d6b36',
  goodSurface: '#e3f0e6',

  /** A value outside its measuring range, or an advisory alarm. */
  warning: '#8a4b00',
  warningSurface: '#fbeedd',

  /** A failed sensor, a fault, or a raised alarm. */
  fault: '#9b1c1c',
  faultSurface: '#fbe6e6',

  /** A value that is no longer current, or whose time is not known. */
  stale: '#4a453c',
  staleSurface: '#e2ded7',

  /** A value the device never sent, or a tank with no configuration. */
  unknown: '#5c5647',
} as const;
