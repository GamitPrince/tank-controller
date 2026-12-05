// Colour tokens for the dashboard.
//
// Direction: the tech lead set P1-26's Figma palette aside on 5 Dec 2026 in
// favour of an industrial high-performance-HMI look (ISA-101). Three rules:
//
//   1. Neutral grey grounds, never white or black.
//   2. Colour is reserved for what is wrong. A normal reading keeps the
//      panel's grey; only warning and fault carry a tint.
//   3. Colour is never the only carrier: every state also has a word, so a
//      screen still reads in monochrome or with a colour deficiency.
//
// tailwind.config.js repeats these values because a Tailwind config cannot
// import TypeScript. colors.test.ts asserts the two agree, so they cannot
// drift apart silently.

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
  page: '#bcbcbc',
  panel: '#cdcdcd',
  ink: '#1a1a1a',
  value: '#101010',
  edge: '#9a9a9a',
};

export const nightPalette: Palette = {
  page: '#2b2b2b',
  panel: '#363636',
  ink: '#e8e8e8',
  value: '#ececec',
  edge: '#4a4a4a',
};

export const palettes: Record<ThemeName, Palette> = {
  day: dayPalette,
  night: nightPalette,
};

/**
 * Vessel fill tokens for the tank mimic. `mark` must stay legible over both
 * `material` and `empty`, and those two must stay distinguishable from each
 * other, so all three are neutral rather than a product colour.
 */
export const vessel: Record<ThemeName, { empty: string; material: string; mark: string }> = {
  day: { empty: '#eeeeee', material: '#747474', mark: '#101010' },
  night: { empty: '#101010', material: '#747474', mark: '#ececec' },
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
    good: { color: '#245f0d', onColor: '#ffffff' },
    warning: { color: '#7d4b12', onColor: '#ffffff' },
    fault: { color: '#9c2526', onColor: '#ffffff' },
    stale: { color: '#4f4f4f', onColor: '#ffffff' },
    unknown: { color: '#4f4f4f', onColor: '#ffffff' },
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

export function stateColor(state: SignalState, theme: ThemeName = 'night'): StateColors {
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
