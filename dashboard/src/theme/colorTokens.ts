/**
 * The contrast arithmetic the palette is held to, and the token shape.
 *
 * ADR-0008 asks for colour plus text on a tablet used with gloves, outdoors, at
 * up to about 50 C ambient. "Readable in sunlight" is not something a reviewer
 * can eyeball from a hex value, so the ratio is computed here and the palette
 * tests assert it. WCAG 2.1 contrast is the measure: 4.5:1 for normal text,
 * 3:1 for large text and for the edge of a control.
 */

/** WCAG 2.1 AA, normal text (below 18.66 px bold / 24 px regular). */
export const WCAG_AA_NORMAL = 4.5;

/** WCAG 2.1 AA, large text and the boundary of a user interface component. */
export const WCAG_AA_LARGE = 3;

/** The smallest text the screens use, in CSS pixels (S-126 criterion 3). */
export const MIN_TEXT_PX = 14;

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** One colour in the palette, with the reading that justifies it. */
export interface ColorToken {
  name: string;
  hex: string;
  rgb: string;
  /** The text colour to print on top of `hex` when it is used as a fill. */
  textColor: string;
  /** Whether `textColor` on `hex` reaches 4.5:1. */
  wcagAA: boolean;
}

export function hexToRgb(hex: string): Rgb {
  const value = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Not a six-digit hex colour: ${hex}`);
  }
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

export function rgbString(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgb(${r}, ${g}, ${b})`;
}

const SRGB_LOW_SLOPE = 12.92;
const SRGB_THRESHOLD = 0.03928;
const SRGB_OFFSET = 0.055;
const SRGB_EXPONENT = 2.4;
const LUMINANCE_OFFSET = 0.05;

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= SRGB_THRESHOLD
    ? c / SRGB_LOW_SLOPE
    : Math.pow((c + SRGB_OFFSET) / (1 + SRGB_OFFSET), SRGB_EXPONENT);
}

/** WCAG relative luminance, 0 for black and 1 for white. */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return (
    0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
  );
}

/** The WCAG contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + LUMINANCE_OFFSET) / (darker + LUMINANCE_OFFSET);
}

export function meetsAA(foreground: string, background: string, large = false): boolean {
  return contrastRatio(foreground, background) >= (large ? WCAG_AA_LARGE : WCAG_AA_NORMAL);
}

/**
 * The text colour to print on a fill: whichever of the two ink colours reads
 * better on it. Both themes print on the same two inks so a swatch looks the
 * same whichever theme drew it.
 */
export const INK_LIGHT = '#ffffff';
export const INK_DARK = '#1b1916';

export function inkOn(fill: string): string {
  return contrastRatio(INK_LIGHT, fill) >= contrastRatio(INK_DARK, fill) ? INK_LIGHT : INK_DARK;
}

export function describeToken(name: string, hex: string): ColorToken {
  const textColor = inkOn(hex);
  return {
    name,
    hex,
    rgb: rgbString(hex),
    textColor,
    wcagAA: meetsAA(textColor, hex),
  };
}
