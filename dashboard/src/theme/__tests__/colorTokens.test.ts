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
  nightPalette,
  dayPalette,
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
import { defaultVariant } from '../../components/ColorCode';
import { isAbnormal } from '../../utils/colorMapping';

const THEMES: [string, Palette][] = [
  ['day', dayPalette],
  ['night', nightPalette],
];

/** The grounds any foreground may find itself on in a given theme. */
function grounds(palette: Palette): string[] {
  return [palette.background, palette.surface, palette.surfaceSunken];
}

/** Every colour in a palette, the per-state roles included. */
function everyHex(palette: Palette): string[] {
  const isHex = (v: unknown): v is string => typeof v === 'string' && v.startsWith('#');
  return [
    ...Object.values(palette).filter(isHex),
    ...Object.values(palette.vessel).filter(isHex),
    ...COLOR_STATES.flatMap((state) => Object.values(palette.states[state]).filter(isHex)),
  ];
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
    const token = describeToken('good-day', dayPalette.good);
    expect(token).toEqual({
      name: 'good-day',
      hex: '#184718',
      rgb: 'rgb(24, 71, 24)',
      textColor: INK_LIGHT,
      wcagAA: true,
    });
  });
});

describe.each(THEMES)('%s palette', (_name, palette) => {
  it.each(COLOR_STATES)('state %s reads on every ground it sits on', (state: ColorState) => {
    const { ink, surface } = statePalette(state, palette);
    for (const ground of [...grounds(palette), surface]) {
      expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it.each(COLOR_STATES)('state %s prints its figure at AA on its tile', (state: ColorState) => {
    const { value, surface } = statePalette(state, palette);
    expect(contrastRatio(value, surface)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
  });

  it.each(COLOR_STATES)('state %s reads as a filled badge', (state: ColorState) => {
    const { fill } = statePalette(state, palette);
    expect(meetsAA(inkOn(fill), fill)).toBe(true);
  });

  it.each(COLOR_STATES)(
    'state %s draws its edge at 3:1 on every ground',
    (state: ColorState) => {
      const { edge } = statePalette(state, palette);
      for (const ground of grounds(palette)) {
        expect(contrastRatio(edge, ground)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
      }
    },
  );

  it('prints body and muted text at AA on every ground', () => {
    for (const ground of grounds(palette)) {
      expect(contrastRatio(palette.text, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(contrastRatio(palette.textMuted, ground)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });

  it('prints the accent at AA on every ground', () => {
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
    for (const hex of everyHex(palette)) {
      const { r, g, b } = hexToRgb(hex);
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      const blueDominates = b > r && b > g;
      expect(blueDominates && spread > 24, `${hex} is blue-dominant`).toBe(false);
    }
  });

  it('gives the three live states colours a reader can tell apart', () => {
    const hexes = (['good', 'warning', 'fault'] as ColorState[]).map(
      (s) => statePalette(s, palette).ink,
    );
    expect(new Set(hexes).size).toBe(3);
  });

  // The ISA-101 rule this palette exists to keep: a plant running normally is
  // drawn in greys, so the one tile that goes wrong is the only colour on the
  // screen. These three tests are what stop that eroding one commit at a time.

  it('leaves a tile with nothing wrong in the panel’s own grey', () => {
    expect(statePalette('good', palette).surface).toBe(palette.surface);
  });

  it('prints a normal reading in plain text, never in green', () => {
    const good = statePalette('good', palette);
    expect(good.value).toBe(palette.text);
    expect(good.value).not.toBe(good.ink);
  });

  it.each(COLOR_STATES)('tints %s’s tile only if something is wrong', (state: ColorState) => {
    const { surface } = statePalette(state, palette);
    const { r, g, b } = hexToRgb(surface);
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);
    if (isAbnormal(state)) {
      expect(saturation, `${state} should carry colour`).toBeGreaterThan(24);
    } else {
      expect(saturation, `${state} should stay neutral`).toBeLessThanOrEqual(8);
    }
  });

  it.each(COLOR_STATES)('fills %s’s badge only if something is wrong', (state: ColorState) => {
    expect(defaultVariant(state)).toBe(isAbnormal(state) ? 'solid' : 'outline');
  });

  describe('the tank mimic', () => {
    const { empty, material, mark } = palette.vessel;

    it('separates the product from the empty vessel at 3:1', () => {
      expect(contrastRatio(material, empty)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
    });

    it('keeps a graduation visible where it crosses the product', () => {
      // The level line is the thing an operator reads from across the floor,
      // so it has to hold up over the fill as well as over the empty vessel.
      expect(contrastRatio(mark, material)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
      expect(contrastRatio(mark, empty)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
    });

    it('draws the product as a neutral, not as a status colour', () => {
      const { r, g, b } = hexToRgb(material);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(8);
      for (const state of COLOR_STATES) {
        expect(material).not.toBe(statePalette(state, palette).ink);
      }
    });
  });
});

describe('palette registry', () => {
  it('offers both themes under their names', () => {
    expect(palettes.day).toBe(dayPalette);
    expect(palettes.night).toBe(nightPalette);
  });

  it('gives the two themes different values for every state', () => {
    for (const state of COLOR_STATES) {
      expect(statePalette(state, dayPalette).ink).not.toBe(
        statePalette(state, nightPalette).ink,
      );
    }
  });

  it('defaults to the light palette when none is passed', () => {
    expect(statePalette('good')).toEqual(statePalette('good', dayPalette));
  });

  it('keeps the readable text floor at 14 px', () => {
    expect(MIN_TEXT_PX).toBeGreaterThanOrEqual(14);
  });
});

describe('the theme barrel', () => {
  it('re-exports the palettes and the contrast helpers it promises', async () => {
    const theme = await import('../index');
    expect(theme.dayPalette).toBe(dayPalette);
    expect(theme.nightPalette).toBe(nightPalette);
    expect(theme.colors).toBe(dayPalette);
    expect(theme.statePalette('good', nightPalette)).toEqual(
      statePalette('good', nightPalette),
    );
    expect(theme.contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(theme.COLOR_STATES).toEqual(COLOR_STATES);
    expect(theme.WCAG_AA_NORMAL).toBe(WCAG_AA_NORMAL);
    expect(theme.MIN_TEXT_PX).toBe(MIN_TEXT_PX);
  });
});
