import { useMemo } from 'react';
import StatusBadge from './StatusBadge';
import { useSensorData } from '@/hooks/useSensorData';
import { useAlarms } from '@/hooks/useAlarms';
import { averageTemperature } from '@/signals/summary';
import { getTimeAgo } from '@/format';
import type { Tank } from '@/types/index';

interface TankPanelProps {
  tank: Tank;
}

export default function TankPanel({ tank }: TankPanelProps): JSX.Element {
  const { data: latest, loading, error } = useSensorData(tank.deviceId);
  const { alarms } = useAlarms(tank.id);

  const isStale = useMemo(() => {
    if (!latest) return false;
    // Check if any signal has liveness != 'live'
    return Object.values(latest.signals).some(
      (signal) => (signal as any).liveness !== 'live',
    );
  }, [latest]);

  const raisedCount = useMemo(
    () => alarms.filter((a) => a.state === 'raised').length,
    [alarms],
  );

  const temperature = useMemo(
    () => (latest ? averageTemperature(latest).mean : null),
    [latest],
  );

  const levelPct = latest?.level.level_pct ?? null;
  const timestampMs = latest?.timestamp_unix_ms ?? Date.now();
  const timeAgo = getTimeAgo(timestampMs);

  if (loading && !latest) {
    return (
      <div className="surface-panel rounded-lg p-md">
        <p className="text-ink text-sm opacity-70">Loading...</p>
      </div>
    );
  }

  if (error && !latest) {
    return (
      <div className="surface-panel rounded-lg p-md">
        <p className="text-ink text-sm opacity-50">{error}</p>
      </div>
    );
  }

  const borderClass = isStale ? 'border-2 border-dashed border-mid' : 'border border-edge';

  return (
    <div
      className={`surface-panel flex flex-col gap-md rounded-lg p-md ${borderClass}`}
      role="article"
      aria-label={`Tank: ${tank.name}`}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-ink text-lg font-semibold">{tank.name}</h3>
        {isStale && <span className="text-xs text-warn opacity-70">Unavailable</span>}
      </div>

      <div className="grid grid-cols-2 gap-md">
        <div className="flex flex-col gap-xs">
          <span className="text-ink text-xs opacity-70">Level</span>
          <div className="flex items-baseline gap-sm">
            <span className="text-value text-2xl font-semibold">{levelPct ?? '—'}%</span>
          </div>
        </div>

        <div className="flex flex-col gap-xs">
          <span className="text-ink text-xs opacity-70">Avg. Temperature</span>
          <div className="flex items-baseline gap-sm">
            <span className="text-value text-2xl font-semibold">
              {temperature ? `${temperature.toFixed(1)}°C` : '—'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-xs">
          <span className="text-ink text-xs opacity-70">Alarms</span>
          <StatusBadge count={raisedCount} />
        </div>

        <div className="flex flex-col gap-xs text-right">
          <span className="text-ink text-xs opacity-70">Updated</span>
          <span className="text-value text-xs">{timeAgo}</span>
        </div>
      </div>
    </div>
  );
}
