/**
 * The colour and size tokens the screens use, in a light and a dark palette.
 *
 * ADR-0008: colour plus text, never colour alone, and the screen must be usable
 * on a tablet with gloves. The site is a hot, dusty, vapour-laden outdoor plant
 * at up to about 50 C ambient, so every colour here is held to WCAG AA against
 * each surface it is printed on, and the palette avoids blue, which washes out
 * in sunlight and is the hue two of the three common colour deficiencies
 * confuse with grey.
 *
 * Where the values come from (S-126, P1-26). The Figma deliverable is eight
 * screenshots per theme, not a token sheet, so the hues were measured from the
 * pixels: green #4ecf27 (the "Online" mark), amber #d98425 and the brand orange
 * #f37121 (headings, the lit burner), red #d54243 and #ae1b1b (the "Offline"
 * mark and the alarm triangle), the dark ground #202020 and the light ground
 * #f2f3f7 with #716666 muted text. Measured straight, most of those fail AA as
 * text: #4ecf27 reads 2.04:1 on white and #d54243 reads 3.64:1 on #202020. So
 * each hue is kept and only its lightness is walked until the colour clears
 * 4.5:1 against every surface it sits on in that theme. The designs' identity
 * survives; the reading does not depend on the weather. `colorTokens.ts` holds
 * the arithmetic and the palette tests assert every pair.
 *
 * The tech lead ratified that trade on 5 Dec 2026: these colours are correct as
 * they stand, and are not meant to match the Figma frames pixel for pixel. If a
 * real P1-26 token sheet ever lands it supersedes the measured hues, but the AA
 * floor stands and any sheet colour below 4.5:1 gets the same treatment.
 */

import { INK_DARK, INK_LIGHT } from './colorTokens';

/** The smallest touch target, in CSS pixels: glove-friendly (S-125 criterion 4). */
export const TOUCH_TARGET_PX = 48;

/** The width at which the metric grid becomes a tablet layout. */
export const TABLET_BREAKPOINT_PX = 768;

/** The four states colour carries, plus the one for a signal never configured. */
export type ColorState = 'good' | 'warning' | 'fault' | 'stale' | 'unknown';

export type ThemeName = 'light' | 'dark';

export interface Palette {
  /** Page and panel surfaces. */
  background: string;
  surface: string;
  surfaceSunken: string;
  border: string;
  borderStrong: string;

  /** Text. */
  text: string;
  textMuted: string;
  textInverse: string;

  /**
   * The P1-26 accent, for headings and icons. The orange is kept as drawn on
   * dark, where it already clears AA, and darkened on light, where #f37121
   * reads only 2.92:1 on white.
   */
  brand: string;

  /** A value that is live and good. */
  good: string;
  goodSurface: string;

  /** A value outside its measuring range, or an advisory alarm. */
  warning: string;
  warningSurface: string;

  /** A failed sensor, a fault, or a raised alarm. */
  fault: string;
  faultSurface: string;

  /** A value that is no longer current, or whose time is not known. */
  stale: string;
  staleSurface: string;

  /** A value the device never sent, or a tank with no configuration. */
  unknown: string;
  unknownSurface: string;
}

export const lightPalette: Palette = {
  background: '#f2f3f7',
  surface: '#ffffff',
  surfaceSunken: '#e8e9ee',
  border: '#716666',
  borderStrong: '#3e3737',

  text: '#1b1916',
  textMuted: '#4a4342',
  textInverse: INK_LIGHT,

  brand: '#b1490a',

  good: '#2d7817',
  goodSurface: '#eaf9e5',

  warning: '#965c1a',
  warningSurface: '#faf0e5',

  fault: '#c72c2d',
  faultSurface: '#fae8e8',

  stale: '#716666',
  staleSurface: '#eeeded',

  unknown: '#5c5647',
  unknownSurface: '#eeedea',
};

export const darkPalette: Palette = {
  background: '#202020',
  surface: '#262626',
  surfaceSunken: '#1a1a1a',
  border: '#9f9595',
  borderStrong: '#cbc2c2',

  text: '#ffffff',
  textMuted: '#cbc2c2',
  textInverse: INK_DARK,

  brand: '#f37121',

  good: '#4ecf27',
  goodSurface: '#2c4126',

  warning: '#dd8e35',
  warningSurface: '#433526',

  fault: '#e17979',
  faultSurface: '#422a2b',

  stale: '#9f9595',
  staleSurface: '#323030',

  unknown: '#b0a99a',
  unknownSurface: '#302e2b',
};

export const palettes: Record<ThemeName, Palette> = {
  light: lightPalette,
  dark: darkPalette,
};

/**
 * The palette the screens use when none is passed.
 *
 * Light is the default: the pilot site is outdoors in daylight, where a light
 * ground is the one that survives sunlight on a tablet. S-126 defines both and
 * the switch itself is Phase 2 (S-126 out of scope).
 */
export const colors: Palette = lightPalette;

/** The foreground and the surface one state wears, in one palette. */
export interface StatePalette {
  foreground: string;
  surface: string;
}

const STATE_KEYS: Record<ColorState, { foreground: keyof Palette; surface: keyof Palette }> = {
  good: { foreground: 'good', surface: 'goodSurface' },
  warning: { foreground: 'warning', surface: 'warningSurface' },
  fault: { foreground: 'fault', surface: 'faultSurface' },
  stale: { foreground: 'stale', surface: 'staleSurface' },
  unknown: { foreground: 'unknown', surface: 'unknownSurface' },
};

export function statePalette(state: ColorState, palette: Palette = colors): StatePalette {
  const keys = STATE_KEYS[state];
  return {
    foreground: palette[keys.foreground] as string,
    surface: palette[keys.surface] as string,
  };
}

/** Every state, for a test or a legend to walk without repeating the list. */
export const COLOR_STATES: readonly ColorState[] = [
  'good',
  'warning',
  'fault',
  'stale',
  'unknown',
];
