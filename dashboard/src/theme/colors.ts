// Colour tokens for the dashboard.
//
// Direction: the tech lead replaced the ISA-101 grey scheme on 7 Dec 2026
// with a light industrial-SaaS look, supplied as a reference screenshot.
// Day is now the theme the app opens in. Two rules survive the change:
//
//   1. Colour is never the only carrier: every state also has a word, so a
//      screen still reads in monochrome or with a colour deficiency.
//   2. Every pair is measured, not eyeballed. tokens.test.ts fails the build
//      on a retint that drops below the WCAG AA thresholds.
//
// The ISA-101 rules this replaces were "neutral grey grounds, never white"
// and "colour reserved for what is wrong". The new direction grounds the
// page in near-white and marks a healthy reading in green.
//
// tailwind.config.js repeats the spacing and type scales because a Tailwind
// config cannot import TypeScript. tokens.test.ts asserts the two agree.

export type ThemeName = 'day' | 'night';

/** The condition a reading is in, after quality and liveness are resolved. */
export type SignalState = 'good' | 'warning' | 'fault' | 'stale' | 'unknown';

export interface Palette {
  /** Page background, behind the panels. */
  page: string;
  /** Panel and card background. */
  panel: string;
  /** Body text and labels. */
  ink: string;
  /** Headline figures. */
  value: string;
  /** Panel and control borders. */
  edge: string;
  /** Sidebar ground, a shade off the page so the two separate. */
  rail: string;
  /** Secondary label text: units, ids, column headings. */
  muted: string;
  /** The brand green, for the active nav item and healthy marks. */
  accent: string;
  /** A wash of the accent, behind the active nav item. */
  accentWash: string;
}

export interface StateColors {
  /**
   * The state's colour. It is used both as text on the panel and as a solid
   * fill, so it has to clear 4.5:1 against the panel as text and 3:1 as a
   * mark. One value serves both rather than two that could drift apart.
   */
  color: string;
  /** Text printed on top of `color` when it is used as a fill. */
  onColor: string;
}

export const dayPalette: Palette = {
  page: '#f4f6f5',
  panel: '#ffffff',
  ink: '#5b665f',
  value: '#1c2621',
  edge: '#e3e7e4',
  rail: '#f8faf9',
  muted: '#6b766f',
  accent: '#2f6b4f',
  accentWash: '#e8f0ea',
};

export const nightPalette: Palette = {
  page: '#2b2b2b',
  panel: '#363636',
  ink: '#e8e8e8',
  value: '#ececec',
  edge: '#4a4a4a',
  rail: '#303030',
  muted: '#a8a8a8',
  accent: '#6fd94f',
  accentWash: '#2f4328',
};

export const palettes: Record<ThemeName, Palette> = {
  day: dayPalette,
  night: nightPalette,
};

/**
 * Vessel fill tokens for the tank mimic. `mark` carries the graduations and
 * has to stay legible over both `material` and `empty`, and those two have to
 * stay apart from each other. The 7 Dec 2026 direction fills the product in
 * the brand green rather than a neutral; tokens.test.ts holds the three
 * contrast pairs so the retint cannot cost legibility.
 */
export const vessel: Record<ThemeName, { empty: string; material: string; mark: string }> = {
  day: { empty: '#eef1ef', material: '#4e8f6d', mark: '#1c2621' },
  night: { empty: '#1e241f', material: '#4e8f6d', mark: '#eef1ef' },
};

// A state's colour is printed on that theme's panel, so it is dark on the day
// panel and light on the night one. `onColor` is the text that goes on top of
// it when it is filled, which is why the day set pairs with white and the
// night set with near-black.
//
// Every pair here is asserted in tokens.test.ts: the colour clears 4.5:1
// against the panel as text and 3:1 as a mark, and `onColor` clears 4.5:1
// against the colour. A retint that drops below those fails the build.
const stateColors: Record<ThemeName, Record<SignalState, StateColors>> = {
  day: {
    good: { color: '#2f6b4f', onColor: '#ffffff' },
    warning: { color: '#9a5b1c', onColor: '#ffffff' },
    fault: { color: '#9c2526', onColor: '#ffffff' },
    stale: { color: '#5a635e', onColor: '#ffffff' },
    unknown: { color: '#5a635e', onColor: '#ffffff' },
  },
  night: {
    good: { color: '#6fd94f', onColor: '#101010' },
    warning: { color: '#e9a356', onColor: '#101010' },
    fault: { color: '#f08a8a', onColor: '#101010' },
    stale: { color: '#b5b5b5', onColor: '#101010' },
    unknown: { color: '#b5b5b5', onColor: '#101010' },
  },
};

/** The word shown beside the colour, so colour is never the only carrier. */
const stateWords: Record<SignalState, string> = {
  good: 'Normal',
  warning: 'Warning',
  fault: 'Fault',
  stale: 'Stale',
  unknown: 'Unknown',
};

export function stateColor(state: SignalState, theme: ThemeName = 'day'): StateColors {
  return stateColors[theme][state];
}

export function stateWord(state: SignalState): string {
  return stateWords[state];
}

/**
 * True when the state must also carry a dashed edge. A dashed border survives
 * monochrome printing and colour deficiency, which a grey tint does not.
 */
export function stateNeedsDashedEdge(state: SignalState): boolean {
  return state === 'stale' || state === 'unknown';
}
