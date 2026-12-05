import { useState } from 'react';
import Card from './Card';
import Badge from './Badge';
import StatusIndicator from './StatusIndicator';
import { signalById, temperatureIds, SignalId } from '@/signals/catalog';
import { present } from '@/signals/present';
import type { LatestResponse } from '@/api/types';
import type { SensorHealth } from '@/types/index';

interface SensorHealthPanelProps {
  health: SensorHealth;
  /** Used for the per-sensor list the panel expands to show. */
  latest: LatestResponse;
}

const GROUPS = [
  { key: 'temperatureSensors', label: 'Temperature sensors', ids: temperatureIds },
  {
    key: 'levelTransmitters',
    label: 'Level transmitters',
    ids: [SignalId.LevelRadarLoopCurrent, SignalId.LevelPressureLoopCurrent],
  },
  {
    key: 'levelSwitches',
    label: 'Level switches',
    ids: [SignalId.LevelSwitchHighHigh, SignalId.LevelSwitchLowLow],
  },
] as const;

/**
 * How many sensors of each kind are healthy.
 *
 * A failed sensor is counted out rather than quietly left in the total, so
 * "5/6" says plainly that one is gone.
 */
export default function SensorHealthPanel({ health, latest }: SensorHealthPanelProps): JSX.Element {
  const [expanded, setExpanded] = useState(false);

  return (
    <Card
      title="Sensor health"
      action={
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="text-ink touch-target text-sm underline opacity-80 hover:opacity-100"
        >
          {expanded ? 'Hide detail' : 'Show detail'}
        </button>
      }
    >
      <ul className="space-y-sm">
        {GROUPS.map((group) => {
          const counts = health[group.key];
          const allHealthy = counts.healthy === counts.total;

          return (
            <li key={group.key} className="space-y-xs">
              <div className="flex items-center justify-between gap-sm">
                <span className="text-ink text-sm">{group.label}</span>
                <span className="flex items-center gap-sm">
                  <span className="text-value text-sm font-semibold tabular-nums">
                    {counts.healthy}/{counts.total}
                  </span>
                  <Badge state={allHealthy ? 'good' : 'fault'}>
                    {allHealthy ? 'All healthy' : 'Attention'}
                  </Badge>
                </span>
              </div>

              {expanded && (
                <ul className="pl-md space-y-xs">
                  {group.ids.map((id) => {
                    const reading = latest.signals[id];
                    const shown = reading ? present(id, reading) : null;
                    return (
                      <li key={id} className="flex items-center gap-sm">
                        <StatusIndicator
                          state={shown?.state ?? 'unknown'}
                          label={shown?.word ?? 'Unknown'}
                          size="sm"
                        />
                        <span className="text-ink flex-1 text-xs opacity-80">
                          {signalById(id)?.label ?? id}
                        </span>
                        <span className="text-ink text-xs opacity-70">
                          {shown?.word ?? 'Unknown'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
