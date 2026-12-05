// Spacing scale. One step is 0.25rem (4px at the browser default), so every
// gap on a screen is a multiple of the same unit.
//
// tailwind.config.js repeats these values; spacing.test.ts asserts they agree.

export const spacing = {
  xs: '0.25rem',
  sm: '0.5rem',
  md: '1rem',
  lg: '1.5rem',
  xl: '2rem',
  '2xl': '3rem',
} as const;

export type SpacingToken = keyof typeof spacing;

/**
 * Minimum size of a control the operator taps. ADR-0008 requires the
 * dashboard to be usable on a tablet with gloves on, which rules out the
 * 24px targets a mouse-only screen can get away with.
 */
export const minTouchTargetPx = 44;
