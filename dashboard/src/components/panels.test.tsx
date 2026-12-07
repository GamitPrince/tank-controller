import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Gauge } from 'lucide-react';
import KPICard from './KPICard';
import TankSchematic from './TankSchematic';
import DigitalInputsGrid from './DigitalInputsGrid';
import SensorHealthPanel from './SensorHealthPanel';
import RecentEventsPanel from './RecentEventsPanel';
import TrendChart from './TrendChart';
import { buildSensorHealth, buildRecentEvents, buildTrend } from '@/api/fixtures';
import { SignalId, temperatureIds } from '@/signals/catalog';
import { FIXED_NOW, latestFixture, renderWithProviders } from '@/test/render';
import { stateColor } from '@/theme/colors';
import { sensorPlacements } from './tankLayout';

describe('KPICard', () => {
  it('shows the label, the figure and the word for its state', () => {
    renderWithProviders(
      <KPICard icon={Gauge} label="Tank Level" value="65.0%" state="good" stateWord="Normal" />,
    );

    expect(screen.getByText('Tank Level')).toBeInTheDocument();
    expect(screen.getByText('65.0%')).toBeInTheDocument();
    expect(screen.getByText('Normal')).toBeInTheDocument();
  });

  // A normal figure keeps the panel's own ink: only a figure that needs
  // attention is tinted, so a glance picks out just those.
  it('tints a figure that needs attention', () => {
    renderWithProviders(
      <KPICard icon={Gauge} label="Level" value="—" state="fault" stateWord="Fault" />,
    );
    expect(screen.getByTestId('kpi-value')).toHaveStyle({
      color: stateColor('fault', 'day').color,
    });
  });

  it('draws a trend mark only when it is given points', () => {
    const { container, unmount } = renderWithProviders(
      <KPICard
        icon={Gauge}
        label="Level"
        value="65%"
        state="good"
        stateWord="Normal"
        spark={{ kind: 'area', points: [1, 2, 3] }}
      />,
    );
    expect(container.querySelector('svg path')).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <KPICard
        icon={Gauge}
        label="Level"
        value="65%"
        state="good"
        stateWord="Normal"
        spark={{ kind: 'area', points: [] }}
      />,
    );
    expect(screen.getByText('65%')).toBeInTheDocument();
  });
});

describe('TankSchematic', () => {
  const render = (latest = latestFixture()): ReturnType<typeof renderWithProviders> =>
    renderWithProviders(<TankSchematic latest={latest} tankName="Tank 01" />);

  it('places every Phase 1 sensor around the vessel', () => {
    render();

    for (const placement of sensorPlacements) {
      expect(screen.getByText(placement.name), placement.name).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`ID ${placement.signalId}`))).toBeInTheDocument();
    }
  });

  it('names the tank in its heading', () => {
    render();
    expect(
      screen.getByRole('heading', { name: 'Tank 01 – Sensor Visualization' }),
    ).toBeInTheDocument();
  });

  // The cloud computes a level from the radar loop only, so the radar box
  // shows a percentage and the pressure box stays in milliamps.
  it('shows the radar as a percentage and the pressure loop as milliamps', () => {
    render();
    expect(screen.getAllByText('65.0 %').length).toBeGreaterThan(0);
    expect(screen.getByText(/mA$/)).toBeInTheDocument();
  });

  it('names the level in the mimic, for anyone who cannot see the drawing', () => {
    render();
    expect(screen.getByRole('img', { name: /Tank mimic, 65.0%/ })).toBeInTheDocument();
  });

  // An empty tank and a tank whose level is not known look the same if the
  // fill is simply left out, so the unknown case says so.
  it('says so when the level is not known', () => {
    const latest = latestFixture();
    latest.level = { level_pct: null, volume_litres: null };
    render(latest);

    expect(screen.getByRole('img', { name: /level not known/ })).toBeInTheDocument();
  });

  it('withholds the figure of a reading that is no longer current', () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { liveness: 'stale', age_ms: 40_000 },
    });
    render(latest);

    expect(screen.getAllByRole('img', { name: 'Stale' }).length).toBeGreaterThan(0);
  });
});

describe('DigitalInputsGrid', () => {
  it('shows all sixteen channels', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);

    for (let channel = 1; channel <= 16; channel += 1) {
      expect(screen.getByTestId(`channel-${channel}`)).toBeInTheDocument();
    }
  });

  // Channel 16 is wired but unused. Showing it as spare matches the terminal
  // strip, and it must never read as healthy.
  it('shows channel 16 as spare, not as healthy', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);
    const spare = screen.getByTestId('channel-16');

    expect(spare).toHaveAttribute('data-state', 'unknown');
    expect(within(spare).getByText(/Spare/)).toBeInTheDocument();
  });

  it('reads a standing alarm contact as a fault', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);
    // Channel 10 is the low pressure level alarm, standing in the fixture.
    expect(screen.getByTestId('channel-10')).toHaveAttribute('data-state', 'fault');
  });

  // An open equipment contact means "not running"; it is not an alarm.
  it('reads a stopped pump as normal, not as an alarm', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);
    const outletPump = screen.getByTestId('channel-5');

    expect(outletPump).toHaveAttribute('data-state', 'good');
    expect(within(outletPump).getByText(/Stopped/)).toBeInTheDocument();
  });

  it('says a channel has no data rather than showing it as clear', () => {
    const latest = latestFixture();
    delete latest.signals[SignalId.StatusMainHeater];
    renderWithProviders(<DigitalInputsGrid latest={latest} />);

    expect(screen.getByTestId('channel-9')).toHaveAttribute('data-state', 'unknown');
  });

  it('counts the active and inactive channels', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);
    expect(screen.getByText(/Active \(\d+\)/)).toBeInTheDocument();
    expect(screen.getByText(/Inactive \(\d+\)/)).toBeInTheDocument();
  });
});

describe('SensorHealthPanel', () => {
  const health = buildSensorHealth();

  it('counts each kind of sensor and totals them', () => {
    renderWithProviders(<SensorHealthPanel health={health} />);

    expect(screen.getByText('Temperature (6)')).toBeInTheDocument();
    expect(screen.getByText('6 / 6')).toBeInTheDocument();
    expect(screen.getByText('Overall')).toBeInTheDocument();
    expect(screen.getByText('10 / 10')).toBeInTheDocument();
  });

  it('flags a group that is missing a sensor', () => {
    renderWithProviders(
      <SensorHealthPanel
        health={{ ...health, temperatureSensors: { healthy: 5, total: 6 } }}
      />,
    );

    expect(screen.getByText('5 / 6')).toBeInTheDocument();
    expect(screen.getAllByText('Degraded').length).toBeGreaterThan(0);
  });

  it('says so when a whole group has stopped reporting', () => {
    renderWithProviders(
      <SensorHealthPanel
        health={{ ...health, levelSwitches: { healthy: 0, total: 2 } }}
      />,
    );
    expect(screen.getByText('None reporting')).toBeInTheDocument();
  });
});

describe('RecentEventsPanel', () => {
  it('lists the events in a table with every column', () => {
    renderWithProviders(<RecentEventsPanel events={buildRecentEvents(FIXED_NOW)} />);

    for (const column of ['Time', 'Severity', 'Source', 'Event', 'Status']) {
      expect(screen.getByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    expect(screen.getAllByRole('row')).toHaveLength(7);
  });

  it('offers a way through to the full history', () => {
    renderWithProviders(<RecentEventsPanel events={buildRecentEvents(FIXED_NOW)} />);
    expect(screen.getByRole('link', { name: 'View All Events' })).toHaveAttribute(
      'href',
      '/alarms',
    );
  });

  it('says so plainly when there is nothing to show', () => {
    renderWithProviders(<RecentEventsPanel events={[]} />);
    expect(screen.getByText('Nothing recorded yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('TrendChart', () => {
  const points = buildTrend('24H', FIXED_NOW);

  it('offers every time range and shows the one selected', () => {
    renderWithProviders(<TrendChart points={points} range="24H" onRangeChange={vi.fn()} />);

    const select = screen.getByRole('combobox');
    expect(select).toHaveValue('24H');
    expect(within(select).getAllByRole('option')).toHaveLength(4);
  });

  it('asks for a new range when one is chosen', async () => {
    const onRangeChange = vi.fn();
    renderWithProviders(
      <TrendChart points={points} range="24H" onRangeChange={onRangeChange} />,
    );

    await userEvent.selectOptions(screen.getByRole('combobox'), '7D');
    expect(onRangeChange).toHaveBeenCalledWith('7D');
  });

  it('draws one line per PT100', () => {
    const { container } = renderWithProviders(
      <TrendChart points={points} range="24H" onRangeChange={vi.fn()} />,
    );
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(temperatureIds.length);
  });

  it('renders without points rather than failing', () => {
    renderWithProviders(<TrendChart points={[]} range="1H" onRangeChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: /trend/i })).toBeInTheDocument();
  });
});
