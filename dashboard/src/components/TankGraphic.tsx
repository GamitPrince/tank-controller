/**
 * The tank schematic: product level and the three temperature zones.
 *
 * The drawing shows only what Phase 1 measures. There is no burner, no valve
 * and no pump in it, because drawing one would imply the screen knows a state
 * it does not read, and a screen must not imply a signal we do not monitor
 * (AGENTS.md section 5). The equipment contacts are shown as tiles with their
 * own words instead.
 *
 * The level fill is drawn only when the cloud could compute a percentage
 * (S-086 answers `ok`) and that figure is current. Any other state draws an
 * empty vessel with the reason written across it, so the operator is never
 * shown a level the cloud did not stand behind.
 *
 * S-126 replaces this placeholder drawing with the P1-26 design. [Confirm]
 */

import type { CSSProperties } from 'react';

import type { LatestValue, Liveness, TankLevel } from '../api/types';
import { fillPercent, formatValue, isCurrent, livenessText } from '../signals/present';
import { signalById } from '../signals/catalog';
import { colors } from '../theme/colors';

/**
 * The drawing's own coordinates; it scales to its box.
 *
 * The vessel sits left of centre so that the pair of temperatures printed to
 * its right has room: two readings at three figures each need about 80 units,
 * and at the old width the second one was cut off at the edge.
 */
const VIEW_WIDTH = 310;
const VIEW_HEIGHT = 320;
const VESSEL_X = 58;
const VESSEL_Y = 30;
const VESSEL_WIDTH = 120;
const VESSEL_HEIGHT = 250;

/** Where each PT100 pair sits up the vessel, as a fraction from the top. */
const ZONES: readonly {
  label: string;
  signalIds: readonly [number, number];
  atFraction: number;
}[] = [
  { label: 'Upper', signalIds: [2001, 2002], atFraction: 0.18 },
  { label: 'Middle', signalIds: [2003, 2004], atFraction: 0.5 },
  { label: 'Bottom', signalIds: [2005, 2006], atFraction: 0.82 },
];

const LEVEL_STATE_TEXT: Record<TankLevel['status'], string> = {
  ok: 'Level',
  fault: 'Level: sensor fault',
  out_of_range: 'Level: out of range',
  stale: 'Level: not current',
  time_unknown: 'Level: time not known',
  unconfigured: 'Level: tank not configured',
  no_reading: 'Level: no reading',
};

export interface TankGraphicProps {
  /** The level figures the cloud computed on read (S-086). */
  level: TankLevel;
  /** The liveness to show for the level, already judged for how long it was held. */
  levelLiveness: Liveness | null;
  /** The newest temperature readings, by signal id, for the zone labels. */
  temperatures: ReadonlyMap<number, LatestValue>;
  /** The liveness to show for each temperature, by signal id. */
  temperatureLiveness: ReadonlyMap<number, Liveness>;
}

export function TankGraphic({
  level,
  levelLiveness,
  temperatures,
  temperatureLiveness,
}: TankGraphicProps) {
  const percent = fillPercent(level, levelLiveness);
  const fillHeight = percent === null ? 0 : (VESSEL_HEIGHT * percent) / 100;
  const fillY = VESSEL_Y + VESSEL_HEIGHT - fillHeight;

  const caption =
    percent === null
      ? levelLiveness !== null && !isCurrent(levelLiveness)
        ? `Level: ${livenessText(levelLiveness).toLowerCase()}`
        : LEVEL_STATE_TEXT[level.status]
      : `Level ${percent.toFixed(1)}%`;

  const volume =
    percent !== null && level.volume_l !== null && level.volume_l !== undefined
      ? `${Math.round(level.volume_l).toLocaleString('en-GB')} L`
      : null;

  return (
    <figure style={figureStyle} data-testid="tank-graphic">
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        role="img"
        aria-label={volume === null ? caption : `${caption}, ${volume}`}
        style={svgStyle}
      >
        <rect
          x={VESSEL_X}
          y={VESSEL_Y}
          width={VESSEL_WIDTH}
          height={VESSEL_HEIGHT}
          rx={10}
          fill={colors.surfaceSunken}
          stroke={colors.borderStrong}
          strokeWidth={3}
        />

        {percent !== null && (
          <rect
            data-testid="level-fill"
            data-percent={percent.toFixed(1)}
            x={VESSEL_X + 3}
            y={fillY}
            width={VESSEL_WIDTH - 6}
            height={fillHeight}
            fill={colors.good}
            opacity={0.85}
            // The level moves with the reading rather than jumping, which makes
            // a change easy to see from across a plant floor.
            style={{ transition: 'y 600ms linear, height 600ms linear' }}
          />
        )}

        {ZONES.map((zone) => {
          const y = VESSEL_Y + VESSEL_HEIGHT * zone.atFraction;
          return (
            <g key={zone.label} data-testid={`zone-${zone.label.toLowerCase()}`}>
              <line
                x1={VESSEL_X}
                y1={y}
                x2={VESSEL_X + VESSEL_WIDTH}
                y2={y}
                stroke={colors.borderStrong}
                strokeWidth={1}
                strokeDasharray="4 3"
              />
              <text x={VESSEL_X - 6} y={y + 4} textAnchor="end" style={zoneLabelStyle}>
                {zone.label}
              </text>
              <text x={VESSEL_X + VESSEL_WIDTH + 6} y={y + 4} style={zoneValueStyle}>
                {zoneText(zone.signalIds, temperatures, temperatureLiveness)}
              </text>
            </g>
          );
        })}
      </svg>

      <figcaption style={captionStyle}>
        <span style={{ fontWeight: 700 }}>{caption}</span>
        {volume !== null && <span style={{ color: colors.textMuted }}>{volume}</span>}
      </figcaption>
    </figure>
  );
}

/** The pair's two readings side by side, or a dash for one that is not current. */
function zoneText(
  signalIds: readonly [number, number],
  temperatures: ReadonlyMap<number, LatestValue>,
  temperatureLiveness: ReadonlyMap<number, Liveness>,
): string {
  return signalIds
    .map((id) => {
      const signal = signalById(id);
      const value = temperatures.get(id);
      const liveness = temperatureLiveness.get(id);
      if (signal === undefined || value === undefined || liveness === undefined) {
        return '—';
      }
      const figure = formatValue(signal, value.quality, value.value);
      if (figure === null || !isCurrent(liveness)) {
        return '—';
      }
      return `${figure}°`;
    })
    .join(' / ');
}

const figureStyle: CSSProperties = {
  margin: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
};

const svgStyle: CSSProperties = {
  width: '100%',
  maxWidth: 320,
  height: 'auto',
};

const captionStyle: CSSProperties = {
  display: 'flex',
  gap: 12,
  alignItems: 'baseline',
  fontSize: 18,
  color: colors.text,
};

const zoneLabelStyle: CSSProperties = {
  fontSize: 11,
  fill: colors.textMuted,
};

const zoneValueStyle: CSSProperties = {
  fontSize: 12,
  fill: colors.text,
  fontVariantNumeric: 'tabular-nums',
};
