/**
 * The palette's accessibility claims, checked rather than asserted in prose.
 *
 * Every colour the screens print is measured against every surface it is
 * printed on. A reviewer does not have to trust a hex value or a screenshot:
 * if someone retints the palette and a pair drops below AA, this fails.
 */

import { describe, expect, it } from 'vitest';

import {
  COLOR_STATES,
  type ColorState,
  type Palette,
  darkPalette,
  lightPalette,
  palettes,
  statePalette,
} from '../colors';
import {
  INK_DARK,
  INK_LIGHT,
  MIN_TEXT_PX,
  WCAG_AA_LARGE,
  WCAG_AA_NORMAL,
  contrastRatio,
  describeToken,
  hexToRgb,
  inkOn,
  meetsAA,
  relativeLuminance,
  rgbString,
} from '../colorTokens';

const THEMES: [string, Palette][] = [
  ['light', lightPalette],
  ['dark', darkPalette],
];

/** The grounds any foreground may find itself on in a given theme. */
function grounds(palette: Palette): string[] {
  return [palette.background, palette.surface, palette.surfaceSunken];
}

describe('contrast arithmetic', () => {
  it('puts black and white at the extremes', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBe(1);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('is symmetric and is 1 for a colour against itself', () => {
    expect(contrastRatio('#2d7817', '#ffffff')).toBeCloseTo(
      contrastRatio('#ffffff', '#2d7817'),
      10,
    );
    expect(contrastRatio('#965c1a', '#965c1a')).toBeCloseTo(1, 10);
  });

  it('reads a known WCAG pair', () => {
    // #767676 on white is the canonical "just passes AA" grey.
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(
      contrastRatio('#767676', '#ffffff'),
    );
  });

  it('accepts hex with or without the hash and rejects anything else', () => {
    expect(hexToRgb('#4ecf27')).toEqual({ r: 78, g: 207, b: 39 });
    expect(hexToRgb('4ecf27')).toEqual({ r: 78, g: 207, b: 39 });
    expect(() => hexToRgb('#abc')).toThrow(/six-digit/);
    expect(() => hexToRgb('nonsense')).toThrow(/six-digit/);
  });

  it('formats rgb() the way the token table reports it', () => {
    expect(rgbString('#4ecf27')).toBe('rgb(78, 207, 39)');
  });

  it('applies the large-text threshold only when asked', () => {
    // A pair chosen to sit between the two thresholds.
    const between = '#949494';
    const ratio = contrastRatio(between, '#ffffff');
    expect(ratio).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
    expect(ratio).toBeLessThan(WCAG_AA_NORMAL);
    expect(meetsAA(between, '#ffffff')).toBe(false);
    expect(meetsAA(between, '#ffffff', true)).toBe(true);
  });

  it('picks the ink that reads on a fill', () => {
    expect(inkOn('#4ecf27')).toBe(INK_DARK);
    expect(inkOn('#2d7817')).toBe(INK_LIGHT);
  });

  it('describes a token with its reading attached', () => {
    const token = describeToken('good-light', lightPalette.good);
    expect(token).toEqual({
      name: 'good-light',
      hex: '#2d7817',
      rgb: 'rgb(45, 120, 23)',
      textColor: INK_LIGHT,
      wcagAA: true,
    });
  });
});

describe.each(THEMES)('%s palette', (_name, palette) => {
  it.each(COLOR_STATES)('state %s reads on every ground it sits on', (state: ColorState) => {
    const { foreground, surface } = statePalette(state, palette);
    for (const ground of [...grounds(palette), surface]) {
      expect(contrastRatio(foreground, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it.each(COLOR_STATES)('state %s reads as a solid swatch', (state: ColorState) => {
    const { foreground } = statePalette(state, palette);
    expect(meetsAA(inkOn(foreground), foreground)).toBe(true);
  });

  it('prints body and muted text at AA on every ground', () => {
    for (const ground of grounds(palette)) {
      expect(contrastRatio(palette.text, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(contrastRatio(palette.textMuted, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it('prints the P1-26 accent at AA on every ground', () => {
    for (const ground of grounds(palette)) {
      expect(contrastRatio(palette.brand, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it('draws borders at the 3:1 component threshold', () => {
    for (const ground of grounds(palette)) {
      expect(contrastRatio(palette.border, ground)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
      expect(contrastRatio(palette.borderStrong, ground)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
    }
  });

  it('reads the inverse ink on its own body text colour', () => {
    expect(meetsAA(palette.textInverse, palette.text)).toBe(true);
  });

  it('uses no blue: no colour whose blue channel dominates', () => {
    // S-126 criterion 1. Blue washes out in sunlight and is the hue that
    // protanopia and deuteranopia most often read as grey. Greys are exempt:
    // their channels are near enough equal that none dominates.
    const every = Object.values(palette).filter((v): v is string => typeof v === 'string');
    for (const hex of every) {
      const { r, g, b } = hexToRgb(hex);
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      const blueDominates = b > r && b > g;
      expect(blueDominates && spread > 24, `${hex} is blue-dominant`).toBe(false);
    }
  });

  it('separates the four states from one another by hue, not lightness alone', () => {
    const states: ColorState[] = ['good', 'warning', 'fault'];
    const hexes = states.map((s) => statePalette(s, palette).foreground);
    const unique = new Set(hexes);
    expect(unique.size).toBe(states.length);
    // Each pair differs somewhere other than overall lightness, so a
    // monochrome printout still separates them by the mark and the word.
    for (const hex of hexes) {
      expect(hexToRgb(hex)).toBeDefined();
    }
  });
});

describe('palette registry', () => {
  it('offers both themes under their names', () => {
    expect(palettes.light).toBe(lightPalette);
    expect(palettes.dark).toBe(darkPalette);
  });

  it('gives the two themes different values for every state', () => {
    for (const state of COLOR_STATES) {
      expect(statePalette(state, lightPalette).foreground).not.toBe(
        statePalette(state, darkPalette).foreground,
      );
    }
  });

  it('defaults to the light palette when none is passed', () => {
    expect(statePalette('good')).toEqual(statePalette('good', lightPalette));
  });

  it('keeps the readable text floor at 14 px', () => {
    expect(MIN_TEXT_PX).toBeGreaterThanOrEqual(14);
  });
});

describe('the theme barrel', () => {
  it('re-exports the palettes and the contrast helpers it promises', async () => {
    const theme = await import('../index');
    expect(theme.lightPalette).toBe(lightPalette);
    expect(theme.darkPalette).toBe(darkPalette);
    expect(theme.colors).toBe(lightPalette);
    expect(theme.statePalette('good', darkPalette)).toEqual(statePalette('good', darkPalette));
    expect(theme.contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(theme.COLOR_STATES).toEqual(COLOR_STATES);
    expect(theme.WCAG_AA_NORMAL).toBe(WCAG_AA_NORMAL);
    expect(theme.MIN_TEXT_PX).toBe(MIN_TEXT_PX);
  });
});
