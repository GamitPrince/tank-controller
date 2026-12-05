/**
 * One state as a colour and a word, together, everywhere it is shown.
 *
 * ADR-0008 asks for colour plus text. The pairing is a component rather than a
 * convention so it cannot be half-applied: there is no way to render the colour
 * without the word, and the mark beside it carries the same meaning again for a
 * reader who cannot separate the hues or who is holding a monochrome printout.
 * The text is never smaller than `MIN_TEXT_PX`.
 *
 * How loud a badge is follows ISA-101 rather than the caller's taste. A state
 * that means something is wrong is filled, so it is the thing the eye lands on;
 * every other state is a quiet outline that leaves the greys alone. A state
 * whose reading cannot be trusted takes a dashed edge as well, which says so
 * without using colour at all. Pass `variant` only to override that for a
 * legend, where every state has to be shown in the same weight.
 */

import type { CSSProperties } from 'react';

import type { ColorState, Palette } from '../theme/colors';
import { colors, statePalette } from '../theme/colors';
import { MIN_TEXT_PX, inkOn } from '../theme/colorTokens';
import { isAbnormal, isDegraded } from '../utils/colorMapping';

export type ColorCodeVariant = 'outline' | 'solid';

export interface ColorCodeProps {
  state: ColorState;
  /** The word shown next to the colour. Never omitted: colour is not enough. */
  label: string;
  /** A mark that reads without colour. */
  icon?: string;
  /** Overrides the weight ISA-101 would pick. For legends. */
  variant?: ColorCodeVariant;
  palette?: Palette;
  /** A longer reading for a screen reader, when the label alone is terse. */
  title?: string;
  testId?: string;
}

/** Filled only when something is wrong; quiet otherwise. */
export function defaultVariant(state: ColorState): ColorCodeVariant {
  return isAbnormal(state) ? 'solid' : 'outline';
}

export function ColorCode({
  state,
  label,
  icon,
  variant = defaultVariant(state),
  palette = colors,
  title,
  testId,
}: ColorCodeProps) {
  const roles = statePalette(state, palette);
  const solid = variant === 'solid';

  return (
    <span
      data-testid={testId ?? `colorcode-${state}`}
      data-state={state}
      data-variant={variant}
      title={title}
      style={{
        ...chipStyle,
        background: solid ? roles.fill : 'transparent',
        color: solid ? inkOn(roles.fill) : roles.ink,
        borderColor: solid ? roles.fill : roles.edge,
        borderStyle: isDegraded(state) ? 'dashed' : 'solid',
      }}
    >
      {icon !== undefined && (
        <span aria-hidden="true" style={markStyle}>
          {icon}
        </span>
      )}
      <span>{label}</span>
    </span>
  );
}

const chipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '2px 8px',
  borderWidth: 1,
  borderRadius: 3,
  // AGENTS.md section 7 and S-126 criterion 3: readable at arm's length on a
  // tablet in sunlight, so never below the floor and never tightly set.
  fontSize: MIN_TEXT_PX,
  lineHeight: 1.4,
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

const markStyle: CSSProperties = {
  fontWeight: 700,
};
