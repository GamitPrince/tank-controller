import { describe, expect, it } from 'vitest';
import tailwindConfig from '../../tailwind.config.js';
import { spacing } from './spacing';
import { fontSize } from './typography';
import {
  palettes,
  stateColor,
  stateNeedsDashedEdge,
  stateWord,
  vessel,
  type SignalState,
  type ThemeName,
} from './colors';
import { AA_NON_TEXT, AA_TEXT, contrastRatio, parseHex, relativeLuminance } from './contrast';

const THEMES: ThemeName[] = ['day', 'night'];
const STATES: SignalState[] = ['good', 'warning', 'fault', 'stale', 'unknown'];

// tailwind.config.js repeats these scales because a Tailwind config cannot
// import TypeScript. These two tests are what stops the copies drifting.
// tailwindConfig.theme.extend is typed as optional because tailwind.config.js
// is plain JS, but this config always sets it; the tests assert that rather
// than widen every access with ?. .
const extend = tailwindConfig.theme?.extend;

describe('the Tailwind config and the token modules', () => {
  it('agree on the spacing scale', () => {
    expect(extend?.spacing).toEqual({ ...spacing });
  });

  it('agree on the type scale', () => {
    expect(extend?.fontSize).toEqual({ ...fontSize });
  });

  // Colour belongs to the token module alone and reaches the page as CSS
  // custom properties, so a hex here would be a second home for it.
  it('leaves colour out of the Tailwind config', () => {
    expect(extend).not.toHaveProperty('colors');
  });
});

describe('contrast arithmetic', () => {
  it('measures the extremes correctly', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 5);
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 2);
  });

  it('does not care which way round the pair is given', () => {
    expect(contrastRatio('#101010', '#cdcdcd')).toBeCloseTo(
      contrastRatio('#cdcdcd', '#101010'),
      10,
    );
  });

  it('rejects anything that is not a 6-digit hex colour', () => {
    expect(() => parseHex('#fff')).toThrow();
    expect(() => parseHex('rebeccapurple')).toThrow();
  });
});

describe('every palette', () => {
  it.each(THEMES)('prints body text legibly on the %s panel', (theme) => {
    const palette = palettes[theme];
    expect(contrastRatio(palette.ink, palette.panel)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(palette.ink, palette.page)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(THEMES)('prints a headline figure legibly on the %s panel', (theme) => {
    const palette = palettes[theme];
    expect(contrastRatio(palette.value, palette.panel)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(THEMES)('separates the %s panel from the page behind it', (theme) => {
    const palette = palettes[theme];
    expect(contrastRatio(palette.edge, palette.panel)).toBeGreaterThanOrEqual(1.2);
  });

  // Never a pure extreme: a page at 0 or 1 is what makes a tint stop
  // registering against it.
  it.each(THEMES)('keeps the %s page off both extremes', (theme) => {
    const page = relativeLuminance(palettes[theme].page);
    expect(page).toBeGreaterThan(0.01);
    expect(page).toBeLessThan(0.95);
  });

  it.each(THEMES)('separates the %s sidebar from the page', (theme) => {
    const palette = palettes[theme];
    expect(palette.rail).not.toEqual(palette.page);
  });

  it.each(THEMES)('prints secondary text legibly on the %s panel', (theme) => {
    const palette = palettes[theme];
    expect(contrastRatio(palette.muted, palette.panel)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  // The active nav item is the accent on its own wash, so that pair has to
  // clear the text threshold like any other label.
  it.each(THEMES)('prints the %s accent legibly on its wash', (theme) => {
    const palette = palettes[theme];
    expect(contrastRatio(palette.accent, palette.accentWash)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

describe('every state colour', () => {
  it.each(THEMES)('prints legibly as text on the %s panel', (theme) => {
    for (const state of STATES) {
      const { color } = stateColor(state, theme);
      expect(
        contrastRatio(color, palettes[theme].panel),
        `${state} on the ${theme} panel`,
      ).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  // StatusIndicator paints its dot in the state's own colour, so the colour
  // has to be visible as a mark on the page as well as on a panel. A dot
  // nobody can see is the whole status gone.
  it.each(THEMES)('stays visible as a mark on the %s page', (theme) => {
    for (const state of STATES) {
      const { color } = stateColor(state, theme);
      expect(
        contrastRatio(color, palettes[theme].page),
        `${state} as a mark on the ${theme} page`,
      ).toBeGreaterThanOrEqual(AA_NON_TEXT);
    }
  });

  it.each(THEMES)('prints its own text legibly when filled, in the %s theme', (theme) => {
    for (const state of STATES) {
      const { color, onColor } = stateColor(state, theme);
      expect(contrastRatio(onColor, color), `${state} text on its fill`).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    }
  });

  it('defaults to the day theme, which is the theme the app opens in', () => {
    expect(stateColor('good')).toEqual(stateColor('good', 'day'));
  });

  // Colour is never the only carrier, so every state has a word.
  it('gives every state a word', () => {
    for (const state of STATES) {
      expect(stateWord(state)).toBeTruthy();
    }
    expect(new Set(STATES.map(stateWord)).size).toBeGreaterThan(1);
  });

  // A dashed edge survives monochrome and colour deficiency, which a grey
  // tint on its own does not.
  it('marks a reading that is not current with a dashed edge', () => {
    expect(stateNeedsDashedEdge('stale')).toBe(true);
    expect(stateNeedsDashedEdge('unknown')).toBe(true);
    expect(stateNeedsDashedEdge('good')).toBe(false);
    expect(stateNeedsDashedEdge('fault')).toBe(false);
  });
});

// The zone graduations cross the fill, so the mark has to stay legible over
// both the product and the empty space, and those two have to stay apart
// from each other.
describe('the tank mimic', () => {
  it.each(THEMES)('keeps all three %s vessel tokens apart', (theme) => {
    const { empty, material, mark } = vessel[theme];
    expect(contrastRatio(mark, material)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(mark, empty)).toBeGreaterThanOrEqual(AA_NON_TEXT);
    expect(contrastRatio(material, empty)).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });

  // The 7 Dec 2026 direction fills the product in the brand green. It has to
  // stay the one green on the mimic: a fill that drifted towards the fault
  // red would read as a condition rather than as the product.
  it.each(THEMES)('fills the %s tank in green, not a warm hue', (theme) => {
    const { r, g, b } = parseHex(vessel[theme].material);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
  });

  // Both themes draw the same product, so the fill does not change meaning
  // when the theme does.
  it('draws the product in one colour across both themes', () => {
    expect(vessel.day.material).toEqual(vessel.night.material);
  });
});
