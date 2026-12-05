/**
 * One state as a colour and a word, together, everywhere it is shown.
 *
 * ADR-0008 asks for colour plus text. The pairing is a component rather than a
 * convention so it cannot be half-applied: there is no way to render the colour
 * without the word, and the mark beside it carries the same meaning again for a
 * reader who cannot separate the hues or who is holding a black-and-white
 * printout. The text is never smaller than `MIN_TEXT_PX`.
 *
 * Two variants, both held to AA by the palette tests:
 *   - `inline`, a tinted chip with the state's own colour as the ink. The usual
 *     one, for a tile footer or a list.
 *   - `solid`, the state's colour as the fill with whichever ink reads on it.
 *     For a legend or a banner that has to be found from across a plant floor.
 */

import type { CSSProperties } from 'react';

import type { ColorState, Palette } from '../theme/colors';
import { colors, statePalette } from '../theme/colors';
import { MIN_TEXT_PX, inkOn } from '../theme/colorTokens';

export type ColorCodeVariant = 'inline' | 'solid';

export interface ColorCodeProps {
  state: ColorState;
  /** The word shown next to the colour. Never omitted: colour is not enough. */
  label: string;
  /** A mark that reads without colour. */
  icon?: string;
  variant?: ColorCodeVariant;
  palette?: Palette;
  /** A longer reading for a screen reader, when the label alone is terse. */
  title?: string;
  testId?: string;
}

export function ColorCode({
  state,
  label,
  icon,
  variant = 'inline',
  palette = colors,
  title,
  testId,
}: ColorCodeProps) {
  const { foreground, surface } = statePalette(state, palette);
  const solid = variant === 'solid';
  const background = solid ? foreground : surface;
  const ink = solid ? inkOn(foreground) : foreground;

  return (
    <span
      data-testid={testId ?? `colorcode-${state}`}
      data-state={state}
      data-variant={variant}
      title={title}
      style={{ ...chipStyle, background, color: ink, borderColor: foreground }}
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
  border: '1px solid',
  borderRadius: 4,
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
