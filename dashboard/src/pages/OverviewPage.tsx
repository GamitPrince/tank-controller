import { useState } from 'react';
import { Bell, Layers, Thermometer, Waves } from 'lucide-react';
import KPICard from '@/components/KPICard';
import TankSchematic from '@/components/TankSchematic';
import TrendChart from '@/components/TrendChart';
import DigitalInputsGrid from '@/components/DigitalInputsGrid';
import SensorHealthPanel from '@/components/SensorHealthPanel';
import RecentEventsPanel from '@/components/RecentEventsPanel';
import { raisedAlarms } from '@/hooks/useAlarms';
import { useTrend } from '@/hooks/useTrend';
import { useDashboardContext } from '@/layouts/DashboardLayout';
import { signalById, temperatureIds } from '@/signals/catalog';
import { recentEventsFrom, sensorHealthFrom } from '@/signals/derive';
import {
  alarmCountSummary,
  levelSummary,
  sensorCountSummary,
  temperatureSummary,
} from '@/signals/summary';
import type { TimeRange, TrendPoint } from '@/types/index';

/** The amber the B-side trend lines use, so the temperature spark matches. */
const TEMPERATURE_SPARK_COLOR = '#b9802c';

/** The last few points of one series, for a card's trend mark. */
function sparkPoints(points: TrendPoint[], key: string, take = 16): number[] {
  return points
    .slice(-take)
    .map((point) => point.values[key])
    .filter((value): value is number => value !== null);
}

export default function OverviewPage(): JSX.Element {
  const { tank, latest, alarms, isLoading, error, refreshNonce } = useDashboardContext();
  const [range, setRange] = useState<TimeRange>('24H');

  // The trend is fetched again when the range, the tank or the refresh nonce
  // changes. Sensor health and recent events are worked out from the readings
  // and alarms already on screen (S-137), never taken from fixtures.
  const { points: trend, error: trendError } = useTrend(tank.id, range, refreshNonce);
  const health = sensorHealthFrom(latest);
  const events = recentEventsFrom(alarms);

  if (isLoading && !latest) {
    return (
      <p role="status" className="text-ink py-6">
        Loading readings…
      </p>
    );
  }

  if (!latest) {
    return (
      <p role="alert" className="text-ink py-6">
        No readings available. {error}
      </p>
    );
  }

  const standing = raisedAlarms(alarms);
  const level = levelSummary(latest);
  const temperature = temperatureSummary(latest);
  const sensors = sensorCountSummary(latest);
  const alarmCount = alarmCountSummary(standing.length);

  const levelKey = signalById(temperatureIds[0])?.label ?? 'Upper A';
  const healthCounts = [
    health.temperatureSensors,
    health.levelTransmitters,
    health.levelSwitches,
  ];

  return (
    /* A column the height of the page: the figures and the event list keep
       their own height and the row between them takes the rest, so the
       screen fits the window without scrolling. */
    <div className="flex h-full flex-col gap-4">
      {error && (
        <p role="alert" className="surface-panel text-ink rounded-lg px-3 py-2 text-sm">
          Showing the last readings received: {error}
        </p>
      )}

      {/* Four across only once there is room for four: below that the label,
          the figure and the trend mark start fighting for the same width. */}
      <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <KPICard
          icon={Waves}
          label="Tank Level"
          value={level.text}
          state={level.state}
          stateWord={level.word}
          spark={{ kind: 'area', points: sparkPoints(trend, levelKey) }}
        />
        <KPICard
          icon={Thermometer}
          label="Average Temperature"
          value={temperature.text}
          state={temperature.state}
          stateWord={temperature.word}
          spark={{ kind: 'area', points: sparkPoints(trend, 'Middle A') }}
          sparkColor={TEMPERATURE_SPARK_COLOR}
        />
        <KPICard
          icon={Layers}
          label="Sensors"
          value={sensors.text}
          state={sensors.state}
          stateWord={sensors.word}
          spark={{ kind: 'bars', points: healthCounts.flatMap((c) => [c.healthy, c.total]) }}
        />
        <KPICard
          icon={Bell}
          label="Active Alarms"
          value={alarmCount.text}
          state={alarmCount.state}
          stateWord={alarmCount.word}
          spark={{ kind: 'meter', points: [standing.length] }}
        />
      </div>

      {/* The mimic on the left, with the trend above the two status panels
          on the right. Both columns stretch to the row, the mimic frame
          and the trend plot taking the slack, so the two end level with
          no dead space in either. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 xl:grid-cols-[55fr_45fr] xl:grid-rows-1">
        <TankSchematic latest={latest} tankName={tank.name} />

        <div className="flex min-h-0 flex-col gap-4">
          {trendError && (
            <p role="status" className="surface-panel text-ink rounded-lg px-3 py-2 text-sm">
              Temperature trend: {trendError}
            </p>
          )}
          <TrendChart points={trend} range={range} onRangeChange={setRange} />
          {/* Side by side from the width at which the row splits in two.
              Below it the row is a single column, so these two have the
              whole page and are wide enough to print a row whole. */}
          <div className="grid shrink-0 grid-cols-1 gap-4 xl:grid-cols-2">
            <SensorHealthPanel health={health} />
            <DigitalInputsGrid latest={latest} />
          </div>
        </div>
      </div>

      <div className="shrink-0">
        <RecentEventsPanel events={events} />
      </div>
    </div>
  );
}
