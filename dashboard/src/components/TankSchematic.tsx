import Card from './Card';
import StatusIndicator from './StatusIndicator';
import { NO_VALUE, present } from '@/signals/present';
import { SignalId, signalById } from '@/signals/catalog';
import type { LatestResponse } from '@/api/types';
import { formatInteger } from '@/format';

interface TankSchematicProps {
  latest: LatestResponse;
}

const TEMPERATURE_ROWS = [
  { level: 'Upper', ids: [SignalId.TempUpperA, SignalId.TempUpperB] },
  { level: 'Middle', ids: [SignalId.TempMiddleA, SignalId.TempMiddleB] },
  { level: 'Bottom', ids: [SignalId.TempBottomA, SignalId.TempBottomB] },
] as const;

/** Graduations every 25%, drawn across the fill as well as the empty space. */
const GRADUATIONS = [25, 50, 75];

function TankMimic({ levelPct }: { levelPct: number | null }): JSX.Element {
  const height = 180;
  const fillHeight = levelPct === null ? 0 : (height * levelPct) / 100;

  return (
    <svg
      viewBox="0 0 120 200"
      className="h-48 w-28"
      role="img"
      aria-label={levelPct === null ? 'Tank level not known' : `Tank level ${levelPct}%`}
    >
      <rect
        x="10"
        y="10"
        width="100"
        height={height}
        fill="var(--color-vessel-empty)"
        stroke="var(--color-vessel-mark)"
        strokeWidth="2"
      />
      {levelPct !== null && (
        <rect
          x="10"
          y={10 + height - fillHeight}
          width="100"
          height={fillHeight}
          fill="var(--color-vessel-material)"
          data-testid="tank-fill"
        />
      )}
      {GRADUATIONS.map((pct) => (
        <line
          key={pct}
          x1="10"
          x2="30"
          y1={10 + height - (height * pct) / 100}
          y2={10 + height - (height * pct) / 100}
          stroke="var(--color-vessel-mark)"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  );
}

function ReadingRow({ latest, signalId }: { latest: LatestResponse; signalId: number }): JSX.Element {
  const reading = latest.signals[signalId];
  const definition = signalById(signalId);
  const shown = reading
    ? present(signalId, reading)
    : { state: 'unknown' as const, word: 'Unknown', text: NO_VALUE, dashedEdge: true, ageText: null };

  return (
    <div className="flex items-center justify-between gap-sm">
      <span className="flex items-center gap-sm">
        <StatusIndicator state={shown.state} label={shown.word} size="sm" />
        <span className="text-ink text-sm opacity-80">{definition?.label ?? signalId}</span>
      </span>
      <span className="text-value text-sm font-semibold tabular-nums">{shown.text}</span>
    </div>
  );
}

/**
 * The tank as a mimic, with every reading that describes it: the six PT100s
 * independently (comparing a pair is Phase 2) and both level transmitters.
 *
 * Level percent is the cloud's figure computed from the radar loop current,
 * so it is shown as a figure in its own right and not re-derived here.
 */
export default function TankSchematic({ latest }: TankSchematicProps): JSX.Element {
  const levelPct = latest.level.level_pct;

  return (
    <Card title="Tank">
      <div className="flex flex-wrap items-start gap-xl">
        <div className="flex flex-col items-center gap-sm">
          <TankMimic levelPct={levelPct} />
          <div className="text-value text-2xl font-bold tabular-nums">
            {levelPct === null ? NO_VALUE : `${levelPct.toFixed(1)}%`}
          </div>
          <div className="text-ink text-xs opacity-70">
            {latest.level.volume_litres === null
              ? 'Volume not known'
              : `${formatInteger(latest.level.volume_litres)} L`}
          </div>
        </div>

        <div className="min-w-56 flex-1 space-y-md">
          <div>
            <h3 className="text-ink mb-sm text-xs font-semibold uppercase opacity-70">
              Product temperature
            </h3>
            <div className="space-y-sm">
              {TEMPERATURE_ROWS.map((row) => (
                <div key={row.level} className="space-y-xs">
                  {row.ids.map((id) => (
                    <ReadingRow key={id} latest={latest} signalId={id} />
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-ink mb-sm text-xs font-semibold uppercase opacity-70">
              Level transmitters
            </h3>
            <div className="space-y-xs">
              <ReadingRow latest={latest} signalId={SignalId.LevelRadarLoopCurrent} />
              <ReadingRow latest={latest} signalId={SignalId.LevelPressureLoopCurrent} />
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
