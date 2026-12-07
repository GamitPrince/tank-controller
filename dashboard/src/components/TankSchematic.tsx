import Card from './Card';
import Badge from './Badge';
import SensorInfoCard from './SensorInfoCard';
import TankIllustration from './TankIllustration';
import {
  connectorPath,
  frame,
  markerColors,
  sensorPlacements,
  type SensorPlacement,
} from './tankLayout';
import { NO_VALUE, present } from '@/signals/present';
import { SignalId } from '@/signals/catalog';
import type { LatestResponse } from '@/api/types';
import type { SignalState } from '@/theme/colors';

interface TankSchematicProps {
  latest: LatestResponse;
  tankName: string;
}

/**
 * What a sensor's box prints.
 *
 * The radar loop current is the one reading the cloud turns into a level, so
 * it shows the computed percentage (S-082). The pressure loop is the
 * secondary measurement and AGENTS.md keeps it a raw value in Phase 1, so it
 * shows milliamps: converting it here would invent a second level reading
 * that nothing downstream agrees with.
 */
function valueFor(placement: SensorPlacement, latest: LatestResponse, fallback: string): string {
  if (placement.signalId === SignalId.LevelRadarLoopCurrent) {
    const pct = latest.level.level_pct;
    return pct === null ? NO_VALUE : `${pct.toFixed(1)} %`;
  }
  return fallback;
}

function Marker({
  placement,
  worstState,
}: {
  placement: SensorPlacement;
  worstState: SignalState;
}): JSX.Element {
  const onLeft = placement.side === 'left';
  const x = onLeft ? frame.vesselLeft : frame.vesselRight;
  const isPipe = placement.marker === 'temperature';

  return (
    <g>
      {isPipe ? (
        <rect
          x={`${x - (onLeft ? 2.5 : 0.5)}%`}
          y={`${placement.anchorY - 0.9}%`}
          width="3%"
          height="1.8%"
          rx="2"
          fill={markerColors[placement.marker]}
        />
      ) : (
        <circle
          cx={`${x}%`}
          cy={`${placement.anchorY}%`}
          r="4"
          fill={markerColors[placement.marker]}
          stroke="#ffffff"
          strokeWidth="1.5"
        />
      )}
      {worstState === 'fault' && (
        <circle
          cx={`${x}%`}
          cy={`${placement.anchorY}%`}
          r="7"
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="1"
          opacity="0.5"
        />
      )}
    </g>
  );
}

/**
 * The tank mimic with every Phase 1 sensor placed around it.
 *
 * The cards and the connector lines share one percentage frame, so they stay
 * joined at any width instead of drifting apart as the card resizes.
 */
export default function TankSchematic({ latest, tankName }: TankSchematicProps): JSX.Element {
  const readings = sensorPlacements.map((placement) => {
    const reading = latest.signals[placement.signalId];
    const presented = present(placement.signalId, reading);
    return { placement, presented };
  });

  const anyNotGood = readings.some((entry) => entry.presented.state !== 'good');
  const headerState: SignalState = anyNotGood ? 'warning' : 'good';

  return (
    <Card
      title={`${tankName} – Sensor Visualization`}
      action={<Badge state={headerState}>{anyNotGood ? 'Check sensors' : 'Normal'}</Badge>}
      className="flex flex-col"
    >
      {/* The frame fills the card, which fills the row, so this column and
          the stack beside it are the same height with no dead space at the
          bottom of either. The sensor boxes sit at percentages of the
          frame, so they spread with it. */}
      <div className="relative mx-auto min-h-[260px] w-full max-w-[760px] flex-1">
        {/* Connectors sit behind the cards and stretch with the frame. */}
        <svg
          className="absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
          aria-hidden
        >
          {readings.map(({ placement }) => (
            <path
              key={placement.signalId}
              d={connectorPath(placement)}
              fill="none"
              stroke="var(--color-edge)"
              strokeWidth="0.3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>

        <div className="absolute inset-x-[36%] inset-y-0 flex items-center justify-center">
          <TankIllustration
            levelPct={latest.level.level_pct}
            levelText={
              latest.level.level_pct === null
                ? NO_VALUE
                : `${latest.level.level_pct.toFixed(1)}%`
            }
          />
        </div>

        {/* Marks on the vessel, over the illustration. */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          {readings.map(({ placement, presented }) => (
            <Marker key={placement.signalId} placement={placement} worstState={presented.state} />
          ))}
        </svg>

        {readings.map(({ placement, presented }) => (
          <div
            key={placement.signalId}
            className="absolute w-[26%] -translate-y-1/2"
            style={{
              top: `${placement.cardY}%`,
              left: placement.side === 'left' ? 0 : undefined,
              right: placement.side === 'right' ? 0 : undefined,
            }}
          >
            <SensorInfoCard
              name={placement.name}
              meta={[...placement.meta, `ID ${placement.signalId}`]}
              value={valueFor(placement, latest, presented.text)}
              state={presented.state}
              stateWord={presented.word}
              dashedEdge={presented.dashedEdge}
            />
          </div>
        ))}
      </div>

      <p className="text-muted mt-2 text-center text-[11px]">
        Pressure loop reads in milliamps: Phase 1 computes a level from the radar only.
      </p>
    </Card>
  );
}
