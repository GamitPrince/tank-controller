// WCAG contrast arithmetic, so a colour choice can be checked rather than
// eyeballed.
//
// The palette tests assert these ratios, which means a retint that drops a
// pair below the threshold fails the build instead of shipping.
//
// axe-core is not used for this: jsdom does no layout, so axe disables its
// own colour-contrast rule there and would report a pass without measuring
// anything. Computing the ratio from the tokens is the stronger check. It
// does not replace a run against a real browser, which is still outstanding.

/** Text has to clear this against its background (WCAG 2.1 AA, normal text). */
export const AA_TEXT = 4.5;

/** A border, icon or other non-text mark has to clear this (AA). */
export const AA_NON_TEXT = 3;

function channelLuminance(value8Bit: number): number {
  const channel = value8Bit / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function parseHex(hex: string): { r: number; g: number; b: number } {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) throw new Error(`Not a 6-digit hex colour: ${hex}`);
  const value = parseInt(match[1], 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  return (
    0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
  );
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}
