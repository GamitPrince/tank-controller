import { useMemo } from 'react';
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
import Select from './Select';
import { signalById, temperatureIds } from '@/signals/catalog';
import type { TimeRange, TrendPoint } from '@/types/index';
import { formatDay, formatHourAndMinute } from '@/format';

interface TrendChartProps {
  points: TrendPoint[];
  range: TimeRange;
  /** Called when the range changes, so the caller can fetch that range. */
  onRangeChange: (range: TimeRange) => void;
}

const RANGE_OPTIONS: readonly { value: TimeRange; label: string }[] = [
  { value: '1H', label: 'Last 1 Hour' },
  { value: '6H', label: 'Last 8 Hours' },
  { value: '24H', label: 'Last 24 Hours' },
  { value: '7D', label: 'Last 7 Days' },
];

/**
 * Line styles, one per PT100.
 *
 * These are not state colours: telling six series apart is a different job
 * from saying something is wrong. The A sensors are solid green and the B
 * sensors dashed amber, so a pair is distinguishable in print and with a
 * colour deficiency, where hue alone would not separate them.
 *
 * Side A and side B are drawn as six independent series, never as a
 * comparison: comparing a pair is a Phase 2 check.
 */
const SERIES_STYLE: Record<string, { color: string; dashed: boolean }> = {
  'Upper A': { color: '#4e8f6d', dashed: false },
  'Middle A': { color: '#2f6b4f', dashed: false },
  'Bottom A': { color: '#1d4a35', dashed: false },
  'Upper B': { color: '#d3a24a', dashed: true },
  'Middle B': { color: '#b9802c', dashed: true },
  'Bottom B': { color: '#8a5a18', dashed: true },
};

const AXIS_TICK = { fill: 'var(--color-muted)', fontSize: 11 };

export default function TrendChart({
  points,
  range,
  onRangeChange,
}: TrendChartProps): JSX.Element {
  const labels = useMemo(
    () => temperatureIds.map((id) => signalById(id)?.label ?? String(id)),
    [],
  );

  const rows = useMemo(
    () => points.map((point) => ({ t: point.timestampUnixMs, ...point.values })),
    [points],
  );

  const formatTick = (value: number): string =>
    range === '7D' ? formatDay(value) : formatHourAndMinute(value);

  return (
    <Card
      title="Temperature Trend"
      action={
        <Select
          label=""
          value={range}
          options={RANGE_OPTIONS}
          onChange={(next): void => onRangeChange(next as TimeRange)}
          className="w-40"
        />
      }
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* The card is a flex column and the plot takes the height the row
          has left, so the stack it sits in ends level with the mimic
          beside it instead of running past it. */}
      <div className="relative min-h-[120px] w-full flex-1">
        {/* Laid over the box rather than inside it: measuring a flex child
            that is still being sized gives the plot the wrong height and
            pushes its legend past the card. */}
        <ResponsiveContainer width="100%" height="100%" className="!absolute inset-0">
          <LineChart data={rows} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--color-edge)" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              domain={['dataMin', 'dataMax']}
              tickFormatter={formatTick}
              tick={AXIS_TICK}
              stroke="var(--color-edge)"
              tickLine={false}
            />
            <YAxis
              tick={AXIS_TICK}
              stroke="var(--color-edge)"
              tickLine={false}
              axisLine={false}
              width={52}
              label={{
                value: 'Temperature (°C)',
                angle: -90,
                position: 'insideLeft',
                style: { fill: 'var(--color-muted)', fontSize: 11 },
              }}
            />
            <Tooltip
              labelFormatter={(value): string => formatTick(Number(value))}
              formatter={(value): string => `${Number(value).toFixed(1)} °C`}
              contentStyle={{
                background: 'var(--color-panel)',
                border: '1px solid var(--color-edge)',
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            {/* Along the bottom, not down the side: six names in a column
                need more height than the plot has on a one-screen page. */}
            <Legend
              layout="horizontal"
              align="center"
              verticalAlign="bottom"
              iconType="plainline"
              wrapperStyle={{ fontSize: 11, paddingTop: 2 }}
            />
            {labels.map((label) => {
              const style = SERIES_STYLE[label];
              return (
                <Line
                  key={label}
                  type="monotone"
                  dataKey={label}
                  name={label}
                  stroke={style.color}
                  strokeWidth={1.75}
                  strokeDasharray={style.dashed ? '5 4' : undefined}
                  dot={false}
                  isAnimationActive={false}
                  // A gap is a gap: joining across it would draw a reading
                  // the device never sent.
                  connectNulls={false}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
