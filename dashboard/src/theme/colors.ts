/**
 * The plant's colour and size tokens, in a day and a night palette.
 *
 * This is an industrial HMI, not a consumer app, so it follows the ISA-101 /
 * High Performance HMI convention rather than the P1-26 mockups (the tech lead
 * set those aside on 5 Dec 2026). Three rules follow from that, and they are
 * the reason the palette looks the way it does:
 *
 *   1. **The ground is neutral grey, never white and never black.** Pure white
 *      glares on a tablet carried outdoors, pure black makes every reflection a
 *      mirror, and both fatigue an operator across a twelve-hour shift. Mid
 *      grey also gives saturated colour something to stand out against.
 *
 *   2. **Colour is reserved for what is wrong.** A tank running normally is
 *      drawn in greys: the tile keeps the panel's own surface and the figure is
 *      plain near-black. Only `warning` and `fault` tint a tile or fill a
 *      badge. This is the point of the whole convention — if a normal plant is
 *      painted green, an operator stops seeing colour, and the one tile that
 *      turns red at 3 a.m. does not announce itself. Green here is a small
 *      confirmation mark, never a field of colour.
 *
 *   3. **Colour is never the only carrier.** Every state has a word and a mark
 *      (ADR-0008), and the two states that mean "do not trust this reading"
 *      also take a dashed edge, so they separate on a monochrome printout and
 *      for an operator with a colour deficiency.
 *
 * Every value below is held to WCAG AA against every surface it is printed on,
 * and the palette tests in `__tests__/colorTokens.test.ts` assert each pair, so
 * a retint that drops below the floor fails the build rather than reaching a
 * plant floor. The hues were chosen as process-industry convention has them —
 * amber for a reading outside its range, red for a fault or a raised alarm,
 * grey for a reading that is no longer current — and then only their lightness
 * was moved until they cleared the floor. No blue anywhere: it washes out in
 * sunlight and is the hue the two common colour deficiencies read as grey.
 */

/** The smallest touch target, in CSS pixels: glove-friendly (S-125 criterion 4). */
export const TOUCH_TARGET_PX = 48;

/** The width at which the metric grid becomes a tablet layout. */
export const TABLET_BREAKPOINT_PX = 768;

/** The states colour carries, plus the one for a signal never configured. */
export type ColorState = 'good' | 'warning' | 'fault' | 'stale' | 'unknown';

export type ThemeName = 'day' | 'night';

/**
 * The jobs one state's colour does. They are separate because each is measured
 * against a different thing, and collapsing them is how a palette ends up
 * readable in one place and not in another.
 */
export interface StateRoles {
  /** The state's colour as text on a ground or on its own surface. */
  ink: string;
  /** The headline figure's colour: plain text when nothing is wrong. */
  value: string;
  /** A tile's background. The panel's own colour unless something is wrong. */
  surface: string;
  /** A tile or badge border. */
  edge: string;
  /** A solid badge's background, for the states that earn one. */
  fill: string;
}

export interface Palette {
  name: ThemeName;

  /** Page and panel grounds. */
  background: string;
  surface: string;
  surfaceSunken: string;
  border: string;
  borderStrong: string;

  /** Text. */
  text: string;
  textMuted: string;
  textInverse: string;

  /** The one accent, for a heading or a logo. Not a status colour. */
  brand: string;

  /**
   * The tank mimic. Product in a vessel is not a status, so it is not coloured
   * (rule 2): it is a neutral solid against a near-empty ground, which is how a
   * P&ID or a mimic panel has always drawn material. The three read against one
   * another at 3:1 or better, including where a graduation crosses the fill,
   * so the level line is findable at a glance and from an angle.
   */
  vessel: {
    /** The unfilled part of the vessel. */
    empty: string;
    /** The product standing in it. */
    material: string;
    /** The outline and the zone graduations. */
    mark: string;
  };

  states: Record<ColorState, StateRoles>;

  /* The flat names the S-125 screens already read. Derived from `states` just
     below, so the two cannot drift apart. */
  good: string;
  goodSurface: string;
  warning: string;
  warningSurface: string;
  fault: string;
  faultSurface: string;
  stale: string;
  staleSurface: string;
  unknown: string;
  unknownSurface: string;
}

type Neutrals = Omit<
  Palette,
  | 'states'
  | 'good'
  | 'goodSurface'
  | 'warning'
  | 'warningSurface'
  | 'fault'
  | 'faultSurface'
  | 'stale'
  | 'staleSurface'
  | 'unknown'
  | 'unknownSurface'
>;

function makePalette(neutrals: Neutrals, states: Record<ColorState, StateRoles>): Palette {
  return {
    ...neutrals,
    states,
    good: states.good.ink,
    goodSurface: states.good.surface,
    warning: states.warning.ink,
    warningSurface: states.warning.surface,
    fault: states.fault.ink,
    faultSurface: states.fault.surface,
    stale: states.stale.ink,
    staleSurface: states.stale.surface,
    unknown: states.unknown.ink,
    unknownSurface: states.unknown.surface,
  };
}

/** Daylight: the pilot site is outdoors, so this is the one that ships. */
export const dayPalette: Palette = makePalette(
  {
    name: 'day',
    background: '#bcbcbc',
    surface: '#cdcdcd',
    surfaceSunken: '#a8a8a8',
    border: '#575757',
    borderStrong: '#232323',
    text: '#111111',
    textMuted: '#333333',
    textInverse: '#ffffff',
    brand: '#692b06',
    vessel: { empty: '#eeeeee', material: '#747474', mark: '#101010' },
  },
  {
    good: {
      ink: '#184718',
      value: '#111111',
      surface: '#cdcdcd',
      edge: '#575757',
      fill: '#216421',
    },
    warning: {
      ink: '#533909',
      value: '#533909',
      surface: '#d4c2a0',
      edge: '#75510c',
      fill: '#e8a21f',
    },
    fault: {
      ink: '#791818',
      value: '#791818',
      surface: '#cba2a2',
      edge: '#a92222',
      fill: '#c62828',
    },
    stale: {
      ink: '#3d3d3d',
      value: '#3d3d3d',
      surface: '#c4c4c4',
      edge: '#575757',
      fill: '#575757',
    },
    unknown: {
      ink: '#423d37',
      value: '#423d37',
      surface: '#c3c2c1',
      edge: '#575757',
      fill: '#5d564d',
    },
  },
);

/** Night shift, and a control room with the lights down. */
export const nightPalette: Palette = makePalette(
  {
    name: 'night',
    background: '#2b2b2b',
    surface: '#363636',
    surfaceSunken: '#1f1f1f',
    border: '#8a8a8a',
    borderStrong: '#c4c4c4',
    text: '#ededed',
    textMuted: '#b4b4b4',
    textInverse: '#111111',
    brand: '#f47d33',
    vessel: { empty: '#101010', material: '#747474', mark: '#ececec' },
  },
  {
    good: {
      ink: '#3cb53c',
      value: '#ededed',
      surface: '#363636',
      edge: '#8a8a8a',
      fill: '#3cb53c',
    },
    warning: {
      ink: '#f4d496',
      value: '#f4d496',
      surface: '#735b2e',
      edge: '#e8a21f',
      fill: '#e8a21f',
    },
    fault: {
      ink: '#ea9696',
      value: '#ea9696',
      surface: '#673131',
      edge: '#db4f4f',
      fill: '#c62828',
    },
    stale: {
      ink: '#a6a6a6',
      value: '#a6a6a6',
      surface: '#3c3c3c',
      edge: '#8a8a8a',
      fill: '#9e9e9e',
    },
    unknown: {
      ink: '#aaa499',
      value: '#aaa499',
      surface: '#3b3b3a',
      edge: '#8a8a8a',
      fill: '#a59d92',
    },
  },
);

export const palettes: Record<ThemeName, Palette> = {
  day: dayPalette,
  night: nightPalette,
};

/**
 * The palette the screens use when none is passed.
 *
 * Day, because the pilot site is an outdoor plant and the tablet is read in
 * sunlight. A switch is Phase 2 (S-126 out of scope); both palettes ship and
 * every component takes one, so the switch is wiring and not a redesign.
 */
export const colors: Palette = dayPalette;

export function statePalette(state: ColorState, palette: Palette = colors): StateRoles {
  return palette.states[state];
}

/** Every state, for a test or a legend to walk without repeating the list. */
export const COLOR_STATES: readonly ColorState[] = [
  'good',
  'warning',
  'fault',
  'stale',
  'unknown',
];
