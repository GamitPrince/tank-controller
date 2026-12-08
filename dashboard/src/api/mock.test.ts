import { describe, expect, it } from 'vitest';
import { createMockClient } from './mock';
import {
  buildLatest,
  buildTrend,
  loopCurrentForPct,
  pctForLoopCurrent,
  plants,
  TREND_POINT_COUNT,
  rangeSpanMs,
} from './fixtures';
import { SignalId, signals, temperatureIds } from '@/signals/catalog';
import { FIXED_NOW } from '@/test/render';
import type { TimeRange } from '@/types/index';

const client = (): ReturnType<typeof createMockClient> =>
  createMockClient({ now: () => FIXED_NOW });

describe('the loop-current conversion', () => {
  // The transmitters report 4-20 mA, not a percentage: no transducer range
  // has been supplied, so the device does not convert and neither does the
  // fixture.
  it('maps an empty tank to 4 mA and a full one to 20 mA', () => {
    expect(loopCurrentForPct(0)).toBe(4);
    expect(loopCurrentForPct(100)).toBe(20);
    expect(loopCurrentForPct(50)).toBe(12);
  });

  it('round-trips a percentage through a loop current', () => {
    for (const pct of [0, 12.5, 65, 99.9, 100]) {
      expect(pctForLoopCurrent(loopCurrentForPct(pct))).toBeCloseTo(pct, 6);
    }
  });
});

describe('the latest fixture', () => {
  it('carries every signal in the Phase 1 catalogue', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    for (const signal of signals) {
      expect(latest.signals[signal.id], `signal ${signal.name}`).toBeDefined();
    }
    expect(Object.keys(latest.signals)).toHaveLength(signals.length);
  });

  it('gives every reading a quality, an age, a liveness and a unit', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    for (const reading of Object.values(latest.signals)) {
      expect(reading).toMatchObject({
        quality: expect.any(String),
        liveness: expect.any(String),
        unit: expect.any(String),
      });
      expect(reading.age_ms).toBeTypeOf('number');
    }
  });

  it('reports the level transmitters in milliamps, in range', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    for (const id of [SignalId.LevelRadarLoopCurrent, SignalId.LevelPressureLoopCurrent]) {
      const reading = latest.signals[id];
      expect(reading.unit).toBe('mA');
      expect(Number(reading.value)).toBeGreaterThanOrEqual(4);
      expect(Number(reading.value)).toBeLessThanOrEqual(20);
    }
  });

  it('reports every temperature inside the 0 to 200 degC design range', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    for (const id of temperatureIds) {
      const value = Number(latest.signals[id].value);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(200);
    }
  });

  it('echoes the device the caller asked for', async () => {
    const latest = await client().getLatest('frdm-other-9999');
    expect(latest.device_id).toBe('frdm-other-9999');
  });

  it('computes the level percent and volume together', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    expect(latest.level.level_pct).not.toBeNull();
    expect(latest.level.volume_litres).not.toBeNull();
  });

  // Something has to be standing, or a screen is only ever exercised against
  // a clean plant.
  it('leaves one alarm contact standing', async () => {
    const latest = await client().getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.AlarmLevelPressureLow].value).toBe(true);
  });

  it('moves between calls, so a screen can be seen updating', async () => {
    let clock = FIXED_NOW;
    const moving = createMockClient({ now: () => clock });

    const first = await moving.getLatest('frdm-test-0001');
    clock += 15_000;
    const second = await moving.getLatest('frdm-test-0001');

    expect(second.signals[SignalId.TempUpperA].value).not.toBe(
      first.signals[SignalId.TempUpperA].value,
    );
  });

  it('builds at the moment it is given, not at the wall clock', () => {
    expect(buildLatest('d', 1234).timestamp_unix_ms).toBe(1234);
  });
});

describe('fault injection', () => {
  it('flags the signal and withholds its value', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.TempUpperA, quality: 'failed-sensor' });

    const latest = await mock.getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.TempUpperA]).toMatchObject({
      quality: 'failed-sensor',
      value: null,
    });
  });

  it('leaves every other signal alone', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.TempUpperA, quality: 'fault' });

    const latest = await mock.getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.TempUpperB].quality).toBe('good');
  });

  it('marks a reading not current when asked', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.TempMiddleB, quality: 'good', stale: true });

    const latest = await mock.getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.TempMiddleB].liveness).toBe('stale');
    expect(latest.signals[SignalId.TempMiddleB].age_ms).toBeGreaterThan(10_000);
  });

  // Level percent is computed from the radar reading, so losing the radar
  // leaves the cloud with nothing to compute from. It must not fall back to
  // the pressure transmitter: comparing the two is Phase 2.
  it('withdraws the level percent when the radar reading goes', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.LevelRadarLoopCurrent, quality: 'failed-sensor' });

    const latest = await mock.getLatest('frdm-test-0001');
    expect(latest.level).toEqual({ level_pct: null, volume_litres: null });
  });

  it('withdraws the level percent when the radar reading is not current', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.LevelRadarLoopCurrent, quality: 'good', stale: true });

    const latest = await mock.getLatest('frdm-test-0001');
    expect(latest.level.level_pct).toBeNull();
  });

  it('counts a faulted PT100 out of the healthy sensors', () => {
    const mock = client();
    expect(mock.getSensorHealth().temperatureSensors).toEqual({ healthy: 6, total: 6 });

    mock.injectFault({ signalId: SignalId.TempBottomA, quality: 'failed-sensor' });
    expect(mock.getSensorHealth().temperatureSensors).toEqual({ healthy: 5, total: 6 });
  });

  it('does not count a faulted level transmitter as a temperature sensor', () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.LevelRadarLoopCurrent, quality: 'fault' });
    expect(mock.getSensorHealth().temperatureSensors.healthy).toBe(6);
  });

  it('clears one fault and clears them all', async () => {
    const mock = client();
    mock.injectFault({ signalId: SignalId.TempUpperA, quality: 'fault' });
    mock.injectFault({ signalId: SignalId.TempUpperB, quality: 'fault' });

    mock.clearFault(SignalId.TempUpperA);
    let latest = await mock.getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.TempUpperA].quality).toBe('good');
    expect(latest.signals[SignalId.TempUpperB].quality).toBe('fault');

    mock.clearFault();
    latest = await mock.getLatest('frdm-test-0001');
    expect(latest.signals[SignalId.TempUpperB].quality).toBe('good');
  });

  it('ignores a fault aimed at a signal that does not exist', async () => {
    const mock = client();
    mock.injectFault({ signalId: 9999, quality: 'fault' });
    await expect(mock.getLatest('frdm-test-0001')).resolves.toBeDefined();
  });
});

describe('the alarm fixture', () => {
  it('has a standing alarm, a cleared one and an acknowledged one', async () => {
    const { alarms, more } = await client().getAlarms('tank-1');

    expect(alarms.filter((a) => a.state === 'raised')).not.toHaveLength(0);
    expect(alarms.filter((a) => a.state === 'cleared')).not.toHaveLength(0);
    expect(alarms.filter((a) => a.acknowledged !== null)).not.toHaveLength(0);
    expect(alarms.filter((a) => a.acknowledged === null)).not.toHaveLength(0);
    expect(more).toBe(false);
  });

  it('names a signal that is in the catalogue', async () => {
    const { alarms } = await client().getAlarms('tank-1');
    const ids = signals.map((s) => s.id);
    for (const alarm of alarms) {
      expect(ids).toContain(alarm.signal_id);
    }
  });

  it('agrees with the reading fixture about which alarm is standing', async () => {
    const mock = client();
    const { alarms } = await mock.getAlarms('tank-1');
    const latest = await mock.getLatest('frdm-test-0001');

    for (const alarm of alarms.filter((a) => a.state === 'raised')) {
      expect(latest.signals[alarm.signal_id].value).toBe(true);
    }
  });
});

describe('the trend fixture', () => {
  const ranges: TimeRange[] = ['1H', '6H', '24H', '7D'];

  it.each(ranges)('returns a full series for %s', async (range) => {
    const points = await client().getTrend('tank-1', range);
    expect(points).toHaveLength(TREND_POINT_COUNT);
  });

  it.each(ranges)('spans the %s it was asked for', (range) => {
    const points = buildTrend(range, FIXED_NOW);
    const span = points[points.length - 1].timestampUnixMs - points[0].timestampUnixMs;
    expect(span).toBeCloseTo(rangeSpanMs(range), -3);
  });

  it('ends at the present and runs forwards', () => {
    const points = buildTrend('24H', FIXED_NOW);
    expect(points[points.length - 1].timestampUnixMs).toBeCloseTo(FIXED_NOW, -2);
    for (let i = 1; i < points.length; i += 1) {
      expect(points[i].timestampUnixMs).toBeGreaterThan(points[i - 1].timestampUnixMs);
    }
  });

  // Each PT100 is its own series: comparing the two of a pair is Phase 2, so
  // the fixture must not pre-combine them.
  it('carries one series per PT100', () => {
    const [point] = buildTrend('1H', FIXED_NOW);
    expect(Object.keys(point.values)).toHaveLength(temperatureIds.length);
  });

  it('keeps every point inside the design range', () => {
    for (const point of buildTrend('7D', FIXED_NOW)) {
      for (const value of Object.values(point.values)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(200);
      }
    }
  });
});

describe('the recent events fixture', () => {
  it('lists at least five events, each with a time and a message', () => {
    const events = client().getRecentEvents();
    expect(events.length).toBeGreaterThanOrEqual(5);
    for (const event of events) {
      expect(event.timestampUnixMs).toBeLessThanOrEqual(FIXED_NOW);
      expect(event.message).toBeTruthy();
      expect(event.signalLabel).toBeTruthy();
    }
  });

  it('covers readings as well as alarms raised and cleared', () => {
    const kinds = new Set(client().getRecentEvents().map((e) => e.kind));
    expect(kinds).toContain('reading');
    expect(kinds).toContain('alarm_raised');
    expect(kinds).toContain('alarm_cleared');
  });
});

describe('the plant fixture', () => {
  it('offers more than one plant, each with at least one tank', () => {
    expect(plants.length).toBeGreaterThan(1);
    for (const plant of plants) {
      expect(plant.tanks.length).toBeGreaterThan(0);
    }
  });

  it('gives every tank its own device', () => {
    const deviceIds = plants.flatMap((p) => p.tanks.map((t) => t.deviceId));
    expect(new Set(deviceIds).size).toBe(deviceIds.length);
  });
});
