import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { LatestValue, Liveness, TankLevel } from '../../api/types';
import { makeValue } from '../../test/fixtures';
import { fillPercent } from '../../signals/present';
import { TankGraphic } from '../TankGraphic';

function level(overrides: Partial<TankLevel> = {}): TankLevel {
  return {
    status: 'ok',
    t: 1_800_000_000,
    quality: 'good',
    age_ms: 120,
    liveness: 'live',
    level_mm: 3400,
    level_percent: 68,
    volume_l: 27_200,
    table_version: 3,
    calculation_version: 1,
    ...overrides,
  };
}

function temperatures(ids: readonly number[] = [2001, 2002, 2003, 2004, 2005, 2006]) {
  const values = new Map<number, LatestValue>();
  const liveness = new Map<number, Liveness>();
  for (const id of ids) {
    values.set(id, makeValue(id));
    liveness.set(id, 'live');
  }
  return { values, liveness };
}

function renderGraphic(
  levelOverrides: Partial<TankLevel> = {},
  levelLiveness: Liveness | null = 'live',
) {
  const temps = temperatures();
  return render(
    <TankGraphic
      level={level(levelOverrides)}
      levelLiveness={levelLiveness}
      temperatures={temps.values}
      temperatureLiveness={temps.liveness}
    />,
  );
}

describe('fillPercent', () => {
  it('gives the percentage for a current, ok level', () => {
    expect(fillPercent(level(), 'live')).toBe(68);
  });

  it('gives nothing when the cloud could not compute one', () => {
    for (const status of [
      'fault',
      'out_of_range',
      'stale',
      'unconfigured',
      'no_reading',
    ] as const) {
      expect(fillPercent(level({ status }), 'live')).toBeNull();
    }
  });

  it('gives nothing when the reading behind it is no longer current', () => {
    expect(fillPercent(level(), 'stale')).toBeNull();
    expect(fillPercent(level(), 'time-unknown')).toBeNull();
    expect(fillPercent(level(), null)).toBeNull();
  });

  it('gives nothing when the figure itself is missing', () => {
    expect(fillPercent(level({ level_percent: null }), 'live')).toBeNull();
  });

  it('clamps a figure outside 0 to 100', () => {
    expect(fillPercent(level({ level_percent: -5 }), 'live')).toBe(0);
    expect(fillPercent(level({ level_percent: 140 }), 'live')).toBe(100);
  });
});

describe('TankGraphic', () => {
  it('draws the vessel', () => {
    renderGraphic();
    expect(screen.getByTestId('tank-graphic')).toBeInTheDocument();
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('draws the fill at the level the cloud computed', () => {
    renderGraphic();
    const fill = screen.getByTestId('level-fill');
    expect(fill.dataset.percent).toBe('68.0');
  });

  it('moves the fill as the level changes', () => {
    const { unmount } = renderGraphic({ level_percent: 10 });
    const low = Number(screen.getByTestId('level-fill').getAttribute('height'));
    unmount();

    renderGraphic({ level_percent: 90 });
    const high = Number(screen.getByTestId('level-fill').getAttribute('height'));

    expect(high).toBeGreaterThan(low);
  });

  it('draws nothing at 0% beyond an empty vessel', () => {
    renderGraphic({ level_percent: 0 });
    expect(Number(screen.getByTestId('level-fill').getAttribute('height'))).toBe(0);
  });

  it('draws no fill and says why when the tank is not configured', () => {
    renderGraphic({ status: 'unconfigured', level_percent: null, volume_l: null });
    expect(screen.queryByTestId('level-fill')).toBeNull();
    expect(screen.getByTestId('tank-graphic')).toHaveTextContent('tank not configured');
  });

  it('draws no fill and says so when the reading is no longer current', () => {
    renderGraphic({}, 'stale');
    expect(screen.queryByTestId('level-fill')).toBeNull();
    expect(screen.getByTestId('tank-graphic')).toHaveTextContent('not current');
  });

  it('shows the volume beside the percentage', () => {
    renderGraphic();
    expect(screen.getByTestId('tank-graphic')).toHaveTextContent('Level 68.0%');
    expect(screen.getByTestId('tank-graphic')).toHaveTextContent('27,200 L');
  });

  it('labels the three temperature zones', () => {
    renderGraphic();
    for (const zone of ['upper', 'middle', 'bottom']) {
      expect(screen.getByTestId(`zone-${zone}`)).toBeInTheDocument();
    }
  });

  it('shows both readings of a pair, independently', () => {
    renderGraphic();
    // 2001 is 85.50 degC and 2002 is 84.90 in the fixture; the pair is reported
    // as two figures because comparing them is Phase 2.
    expect(screen.getByTestId('zone-upper')).toHaveTextContent('85.5° / 84.9°');
  });

  it('dashes out a zone reading the device has not sent', () => {
    const temps = temperatures([2001]);
    render(
      <TankGraphic
        level={level()}
        levelLiveness="live"
        temperatures={temps.values}
        temperatureLiveness={temps.liveness}
      />,
    );
    expect(screen.getByTestId('zone-upper')).toHaveTextContent('85.5° / —');
    expect(screen.getByTestId('zone-middle')).toHaveTextContent('— / —');
  });

  it('dashes out a zone reading that is no longer current', () => {
    const temps = temperatures();
    temps.liveness.set(2001, 'stale');
    render(
      <TankGraphic
        level={level()}
        levelLiveness="live"
        temperatures={temps.values}
        temperatureLiveness={temps.liveness}
      />,
    );
    expect(screen.getByTestId('zone-upper')).toHaveTextContent('— / 84.9°');
  });

  it('matches its snapshot', () => {
    const { container } = renderGraphic();
    expect(container.firstChild).toMatchSnapshot();
  });
});
