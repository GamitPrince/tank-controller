import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import KPICard from './KPICard';
import TankSchematic from './TankSchematic';
import DigitalInputsGrid from './DigitalInputsGrid';
import SensorHealthPanel from './SensorHealthPanel';
import RecentEventsPanel from './RecentEventsPanel';
import TrendChart from './TrendChart';
import { buildSensorHealth, buildRecentEvents, buildTrend } from '@/api/fixtures';
import { SignalId, signalById, temperatureIds } from '@/signals/catalog';
import { FIXED_NOW, latestFixture, renderWithProviders } from '@/test/render';
import { stateColor } from '@/theme/colors';

describe('KPICard', () => {
  it('shows the label, the figure and the word for its state', () => {
    renderWithProviders(
      <KPICard label="Tank level" value="65.0%" state="good" stateWord="Normal" />,
    );

    expect(screen.getByText('Tank level')).toBeInTheDocument();
    expect(screen.getByText('65.0%')).toBeInTheDocument();
    expect(screen.getByText('Normal')).toBeInTheDocument();
  });

  // A normal figure keeps the panel's own ink: only a figure that needs
  // attention is tinted, so a glance picks out just those.
  it('leaves a normal figure untinted and tints one that needs attention', () => {
    const { unmount } = renderWithProviders(
      <KPICard label="Level" value="65.0%" state="good" stateWord="Normal" />,
    );
    expect(screen.getByTestId('kpi-value').style.color).toBe('');
    unmount();

    renderWithProviders(<KPICard label="Level" value="—" state="fault" stateWord="Fault" />);
    expect(screen.getByTestId('kpi-value')).toHaveStyle({
      color: stateColor('fault', 'night').color,
    });
  });

  it('shows the age when it is given and omits it when it is not', () => {
    const { unmount } = renderWithProviders(
      <KPICard label="Level" value="65%" state="good" stateWord="Normal" ageText="5 s ago" />,
    );
    expect(screen.getByText('5 s ago')).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <KPICard label="Level" value="65%" state="good" stateWord="Normal" ageText={null} />,
    );
    expect(screen.queryByText('5 s ago')).not.toBeInTheDocument();
  });
});

describe('TankSchematic', () => {
  it('shows all six PT100s by name', () => {
    renderWithProviders(<TankSchematic latest={latestFixture()} />);

    for (const id of temperatureIds) {
      const label = signalById(id)?.label ?? '';
      expect(screen.getByText(label), `the label for ${label}`).toBeInTheDocument();
    }
  });

  it('shows both level transmitters', () => {
    renderWithProviders(<TankSchematic latest={latestFixture()} />);
    expect(screen.getByText('Radar level')).toBeInTheDocument();
    expect(screen.getByText('Pressure level')).toBeInTheDocument();
  });

  it('shows the level percent and the volume', () => {
    renderWithProviders(<TankSchematic latest={latestFixture()} />);
    expect(screen.getByText('65.0%')).toBeInTheDocument();
    expect(screen.getByText('325,000 L')).toBeInTheDocument();
  });

  it('draws the fill in proportion to the level', () => {
    renderWithProviders(<TankSchematic latest={latestFixture()} />);
    // 65% of the 180-unit vessel.
    expect(screen.getByTestId('tank-fill')).toHaveAttribute('height', '117');
  });

  it('names the level in the mimic, for anyone who cannot see the drawing', () => {
    renderWithProviders(<TankSchematic latest={latestFixture()} />);
    expect(screen.getByRole('img', { name: 'Tank level 65%' })).toBeInTheDocument();
  });

  // An empty tank and a tank whose level is not known look the same if the
  // fill is simply left out, so the unknown case says so in words.
  it('draws no fill and says so when the level is not known', () => {
    const latest = latestFixture();
    latest.level = { level_pct: null, volume_litres: null };
    renderWithProviders(<TankSchematic latest={latest} />);

    expect(screen.queryByTestId('tank-fill')).not.toBeInTheDocument();
    expect(screen.getByText('Volume not known')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tank level not known' })).toBeInTheDocument();
  });

  it('withholds the figure of a reading that is no longer current', () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { liveness: 'stale', age_ms: 40_000 },
    });
    renderWithProviders(<TankSchematic latest={latest} />);

    expect(screen.getByRole('img', { name: 'Stale' })).toBeInTheDocument();
  });

  it('copes with a signal the response left out', () => {
    const latest = latestFixture();
    delete latest.signals[SignalId.TempBottomB];
    renderWithProviders(<TankSchematic latest={latest} />);

    expect(screen.getByText('Bottom B')).toBeInTheDocument();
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
    expect(within(spare).getByText('Spare')).toBeInTheDocument();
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
    expect(within(outletPump).getByText('Stopped')).toBeInTheDocument();
  });

  it('shows a running pump as running', () => {
    renderWithProviders(<DigitalInputsGrid latest={latestFixture()} />);
    expect(within(screen.getByTestId('channel-4')).getByText('Running')).toBeInTheDocument();
  });

  it('says a channel has no data rather than showing it as clear', () => {
    const latest = latestFixture();
    delete latest.signals[SignalId.StatusMainHeater];
    renderWithProviders(<DigitalInputsGrid latest={latest} />);

    const channel = screen.getByTestId('channel-9');
    expect(channel).toHaveAttribute('data-state', 'unknown');
    expect(within(channel).getByText('—')).toBeInTheDocument();
  });
});

describe('SensorHealthPanel', () => {
  const health = buildSensorHealth();

  it('counts each kind of sensor', () => {
    renderWithProviders(<SensorHealthPanel health={health} latest={latestFixture()} />);

    expect(screen.getByText('Temperature sensors')).toBeInTheDocument();
    expect(screen.getByText('6/6')).toBeInTheDocument();
    expect(screen.getAllByText('2/2')).toHaveLength(2);
  });

  it('flags a group that is missing a sensor', () => {
    renderWithProviders(
      <SensorHealthPanel
        health={{ ...health, temperatureSensors: { healthy: 5, total: 6 } }}
        latest={latestFixture()}
      />,
    );

    expect(screen.getByText('5/6')).toBeInTheDocument();
    expect(screen.getByText('Attention')).toBeInTheDocument();
  });

  it('lists each sensor only once it is expanded', async () => {
    renderWithProviders(<SensorHealthPanel health={health} latest={latestFixture()} />);

    expect(screen.queryByText('Upper A')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Show detail' }));
    expect(screen.getByText('Upper A')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide detail' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Hide detail' }));
    expect(screen.queryByText('Upper A')).not.toBeInTheDocument();
  });

  it('names the state of each sensor in the detail', async () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { value: null, quality: 'failed-sensor' },
    });
    renderWithProviders(<SensorHealthPanel health={health} latest={latest} />);

    await userEvent.click(screen.getByRole('button', { name: 'Show detail' }));
    expect(screen.getAllByText('Fault').length).toBeGreaterThan(0);
  });
});

describe('RecentEventsPanel', () => {
  it('lists the events with their times', () => {
    renderWithProviders(<RecentEventsPanel events={buildRecentEvents(FIXED_NOW)} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getAllByText('Raised').length).toBeGreaterThan(0);
  });

  it('puts the newest event first, whatever order it was given them in', () => {
    const events = buildRecentEvents(FIXED_NOW);
    const shuffled = [events[3], events[0], events[5], events[1], events[4], events[2]];
    renderWithProviders(<RecentEventsPanel events={shuffled} />);

    const times = screen.getAllByRole('listitem').map((item) => {
      const element = item.querySelector('time');
      return new Date(element?.getAttribute('dateTime') ?? 0).getTime();
    });
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('says so plainly when there is nothing to show', () => {
    renderWithProviders(<RecentEventsPanel events={[]} />);
    expect(screen.getByText('No events recorded.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });
});

describe('TrendChart', () => {
  const points = buildTrend('24H', FIXED_NOW);

  it('offers every time range and marks the one showing', () => {
    renderWithProviders(
      <TrendChart points={points} range="24H" onRangeChange={vi.fn()} />,
    );

    for (const range of ['1H', '6H', '24H', '7D']) {
      expect(screen.getByRole('button', { name: range })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: '24H' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('asks for a new range when one is chosen', async () => {
    const onRangeChange = vi.fn();
    renderWithProviders(
      <TrendChart points={points} range="24H" onRangeChange={onRangeChange} />,
    );

    await userEvent.click(screen.getByRole('button', { name: '7D' }));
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
