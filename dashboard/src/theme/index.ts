/** The design system's public surface: one import for tokens and contrast. */

export type { ColorState, Palette, StateRoles, ThemeName } from './colors';
export {
  COLOR_STATES,
  TABLET_BREAKPOINT_PX,
  TOUCH_TARGET_PX,
  colors,
  dayPalette,
  nightPalette,
  palettes,
  statePalette,
} from './colors';

export type { ColorToken, Rgb } from './colorTokens';
export {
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
} from './colorTokens';
