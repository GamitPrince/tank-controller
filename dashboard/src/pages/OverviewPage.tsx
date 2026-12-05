import { useMemo, useState } from 'react';
import KPICard from '@/components/KPICard';
import TankSchematic from '@/components/TankSchematic';
import TrendChart from '@/components/TrendChart';
import DigitalInputsGrid from '@/components/DigitalInputsGrid';
import SensorHealthPanel from '@/components/SensorHealthPanel';
import RecentEventsPanel from '@/components/RecentEventsPanel';
import { mockClient } from '@/api/mock';
import { raisedAlarms, useAlarms } from '@/hooks/useAlarms';
import { useLatestData } from '@/hooks/useLatestData';
import { useDashboardContext } from '@/layouts/DashboardLayout';
import {
  alarmCountSummary,
  levelSummary,
  sensorCountSummary,
  temperatureSummary,
  type Summary,
} from '@/signals/summary';
import type { TimeRange } from '@/types/index';

export default function OverviewPage(): JSX.Element {
  const { tank } = useDashboardContext();
  const [range, setRange] = useState<TimeRange>('24H');

  const { latest, isLoading, error } = useLatestData(tank.deviceId);
  const { alarms } = useAlarms(tank.id);

  const trend = useMemo(() => mockClient.getTrend(range), [range]);

  if (isLoading && !latest) {
    return (
      <p role="status" className="text-ink p-md">
        Loading readings…
      </p>
    );
  }

  if (!latest) {
    return (
      <p role="alert" className="text-ink p-md">
        No readings available. {error}
      </p>
    );
  }

  const standing = raisedAlarms(alarms);
  const level = levelSummary(latest);
  const temperature = temperatureSummary(latest);
  const sensors = sensorCountSummary(latest);
  const alarmCount = alarmCountSummary(standing.length);

  return (
    <div className="space-y-md">
      {error && (
        <p role="alert" className="text-ink border-edge rounded border p-sm text-sm">
          Showing the last readings received: {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-4">
        <KPICard label="Tank level" {...toCardProps(level)} />
        <KPICard label="Average temperature" {...toCardProps(temperature)} />
        <KPICard label="Signals reporting" {...toCardProps(sensors)} />
        <KPICard label="Alarms standing" {...toCardProps(alarmCount)} />
      </div>

      <div className="grid grid-cols-1 gap-md xl:grid-cols-3">
        <div className="xl:col-span-2">
          <TankSchematic latest={latest} />
        </div>
        <SensorHealthPanel health={mockClient.getSensorHealth()} latest={latest} />
      </div>

      <TrendChart points={trend} range={range} onRangeChange={setRange} />

      <DigitalInputsGrid latest={latest} />

      <RecentEventsPanel events={mockClient.getRecentEvents()} />
    </div>
  );
}

interface KPIProps {
  value: string;
  state: Summary['state'];
  stateWord: string;
}

function toCardProps(summary: Summary): KPIProps {
  return { value: summary.text, state: summary.state, stateWord: summary.word };
}
