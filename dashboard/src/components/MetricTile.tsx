/**
 * One signal's tile: what it is, what it reads, and how much to trust it.
 *
 * The tile is pure. Everything it shows is decided before it is rendered, in
 * `src/signals/freshness.ts` and `src/signals/present.ts`, so the rule that
 * matters most — never show stale data as live — is tested on the functions
 * rather than inferred from the markup, and the tile can be snapshotted for
 * every quality and liveness in turn.
 *
 * Colour never carries meaning alone (ADR-0008): the quality has a mark and a
 * word beside it, and a value that is not current says so in text as well as
 * in grey.
 */

import type { CSSProperties } from 'react';

import type { LatestValue, Liveness } from '../api/types';
import type { SignalSpec } from '../signals/catalog';
import {
  formatAge,
  formatValue,
  isCurrent,
  isRaised,
  livenessText,
  qualityPresentation,
  tilePalette,
} from '../signals/present';
import { TOUCH_TARGET_PX, colors, statePalette } from '../theme/colors';
import { MIN_TEXT_PX } from '../theme/colorTokens';
import { isDegraded } from '../utils/colorMapping';
import { ColorCode } from './ColorCode';

export interface MetricTileProps {
  signal: SignalSpec;
  /** The newest reading, or null when the device has not sent this signal. */
  value: LatestValue | null;
  /** The age to show, already judged against the backend's clock. */
  ageMs: number | null;
  /** The liveness to show, already degraded for how long the body was held. */
  liveness: Liveness | null;
}

const NO_READING_TEXT = 'No reading';

export function MetricTile({ signal, value, ageMs, liveness }: MetricTileProps) {
  if (value === null || liveness === null) {
    return (
      <div
        role="group"
        aria-label={`${signal.label}: ${NO_READING_TEXT}`}
        data-testid={`tile-${signal.name}`}
        data-liveness="none"
        data-quality="none"
        style={{
          ...tileStyle,
          background: statePalette('unknown').surface,
          borderColor: statePalette('unknown').edge,
          borderStyle: 'dashed',
        }}
      >
        <span style={labelStyle}>{signal.label}</span>
        <span style={{ ...readingStyle, color: colors.textMuted }}>{NO_READING_TEXT}</span>
        <span style={footerStyle}>
          <ColorCode state="unknown" icon="—" label="Not sent" />
          <span style={{ color: colors.textMuted }}>age unknown</span>
        </span>
      </div>
    );
  }

  const quality = qualityPresentation(value.quality);
  const raised = isRaised(signal, value.quality, value.value);
  // The tile and its badge both wear the resolved state, not the quality's own
  // colour, so a reading that is no longer current cannot show a live red or a
  // live green. A tile with nothing wrong keeps the panel's grey.
  const palette = tilePalette(value.quality, liveness, raised);
  const figure = formatValue(signal, value.quality, value.value);
  const current = isCurrent(liveness);

  // The accessible name says the same things the tile does, in the same order,
  // so a screen reader cannot read a stale value as a live one either.
  const spoken = [
    signal.label,
    figure === null ? quality.text : `${figure}${signal.unit === '' ? '' : ` ${signal.unit}`}`,
    quality.text,
    livenessText(liveness),
    formatAge(ageMs),
  ].join(', ');

  return (
    <div
      role="group"
      aria-label={spoken}
      data-testid={`tile-${signal.name}`}
      data-liveness={liveness}
      data-quality={value.quality}
      data-current={String(current)}
      data-raised={String(raised)}
      style={{
        ...tileStyle,
        background: palette.surface,
        borderColor: palette.edge,
        borderStyle: isDegraded(palette.state) ? 'dashed' : 'solid',
      }}
    >
      <span style={labelStyle}>{signal.label}</span>

      {figure === null ? (
        <span style={{ ...readingStyle, color: palette.ink }}>{quality.text}</span>
      ) : (
        <span style={{ ...readingStyle, color: palette.value }}>
          {figure}
          {signal.unit !== '' && <span style={unitStyle}>{signal.unit}</span>}
        </span>
      )}

      <span style={footerStyle}>
        <ColorCode state={palette.state} icon={palette.icon} label={palette.text} />
        <span
          style={{
            color: current ? colors.textMuted : colors.stale,
            fontWeight: current ? 400 : 700,
          }}
        >
          {livenessText(liveness)}
        </span>
        <span style={{ color: colors.textMuted }}>{formatAge(ageMs)}</span>
      </span>
    </div>
  );
}

const tileStyle: CSSProperties = {
  // Glove-friendly: comfortably past the 48 px minimum in both directions
  // (S-125 criterion 4), and nothing inside it is smaller.
  minWidth: TOUCH_TARGET_PX * 3,
  minHeight: TOUCH_TARGET_PX * 2,
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  gap: 4,
  padding: 12,
  borderWidth: 2,
  // Square corners and a flat fill: a process display, not a card deck.
  borderRadius: 2,
  color: colors.text,
};

const labelStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 600,
  color: colors.textMuted,
};

const readingStyle: CSSProperties = {
  fontSize: 30,
  fontWeight: 700,
  lineHeight: 1.1,
  fontVariantNumeric: 'tabular-nums',
};

const unitStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
  marginLeft: 4,
};

const footerStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px 10px',
  // S-126 criterion 3: nothing on a tile is set below the readable floor.
  fontSize: MIN_TEXT_PX,
  lineHeight: 1.4,
};
