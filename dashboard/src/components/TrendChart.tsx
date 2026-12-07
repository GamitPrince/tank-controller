import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Card from './Card';
import Button from './Button';
import { SignalId, signalById, temperatureIds } from '@/signals/catalog';
import type { TimeRange, TrendPoint } from '@/types/index';
import { formatDay, formatHourAndMinute } from '@/format';

interface TrendChartProps {
  /** Called when the range changes, so the caller can fetch that range. */
  points: TrendPoint[];
  range: TimeRange;
  onRangeChange: (range: TimeRange) => void;
}

const RANGES: readonly TimeRange[] = ['1H', '6H', '24H', '7D'];

/**
 * Line colours. These are not state colours: a series has to be told apart
 * from the others, which is a different job from saying something is wrong.
 * Each pair shares a hue and differs in lightness, so the two sensors at one
 * level stay readable together without implying a comparison.
 */
const SERIES_STROKE: Record<number, string> = {
  [SignalId.TempUpperA]: '#7fb3d5',
  [SignalId.TempUpperB]: '#2e6f9e',
  [SignalId.TempMiddleA]: '#c5a3d0',
  [SignalId.TempMiddleB]: '#7d4e94',
  [SignalId.TempBottomA]: '#bdbdbd',
  [SignalId.TempBottomB]: '#6f6f6f',
};

function formatTick(timestampUnixMs: number, range: TimeRange): string {
  // A week of points cannot be told apart by clock time alone.
  return range === '7D' ? formatDay(timestampUnixMs) : formatHourAndMinute(timestampUnixMs);
}

/**
 * Product temperature over time, one line per PT100.
 *
 * The six sensors are plotted independently. Comparing the two sensors of a
 * pair is a Phase 2 check, so this screen does not present them as a pair or
 * draw a difference.
 */
export default function TrendChart({ points, range, onRangeChange }: TrendChartProps): JSX.Element {
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(new Set());

  const rows = useMemo(
    () =>
      points.map((point) => ({
        tick: formatTick(point.timestampUnixMs, range),
        ...point.values,
      })),
    [points, range],
  );

  const series = temperatureIds.map((id) => ({
    id,
    label: signalById(id)?.label ?? String(id),
    stroke: SERIES_STROKE[id],
  }));

  const toggleSeries = (label: string): void => {
    setHiddenSeries((current) => {
      const next = new Set(current);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  };

  return (
    <Card
      title="Product temperature trend"
      action={
        <div role="group" aria-label="Time range" className="flex gap-sm">
          {RANGES.map((option) => (
            <Button
              key={option}
              variant={option === range ? 'selected' : 'default'}
              onClick={() => onRangeChange(option)}
            >
              {option}
            </Button>
          ))}
        </div>
      }
    >
      <div style={{ width: '100%', height: 300 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--color-edge)" strokeDasharray="3 3" />
            <XAxis dataKey="tick" stroke="var(--color-ink)" tick={{ fontSize: 12 }} minTickGap={24} />
            <YAxis
              stroke="var(--color-ink)"
              tick={{ fontSize: 12 }}
              unit=" °C"
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-panel)',
                border: '1px solid var(--color-edge)',
                color: 'var(--color-ink)',
              }}
              formatter={(value: number) => [`${value} °C`]}
            />
            <Legend onClick={(entry) => toggleSeries(String(entry.value))} />
            {series.map((item) => (
              <Line
                key={item.id}
                type="monotone"
                dataKey={item.label}
                name={item.label}
                stroke={item.stroke}
                strokeWidth={2}
                dot={false}
                hide={hiddenSeries.has(item.label)}
                // A gap in the data stays a gap: joining across it would
                // invent readings the device never sent.
                connectNulls={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
