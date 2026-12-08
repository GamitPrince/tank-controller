import { describe, expect, it } from 'vitest';
import {
  adaptAlarms,
  adaptLatest,
  adaptTrend,
  scaled,
  type AlarmEventWire,
  type LatestValueWire,
  type LatestWire,
  type ReadingMinuteWire,
} from './adapt';
import { ApiError } from './errors';
import { SignalId } from '@/signals/catalog';

// Shapes copied from the backend's pydantic models (backend/tankapi/latest.py,
// alarm_history.py, reading_minutes.py), trimmed to the fields read.
const SERVER_TIME = 1_765_000_000.25;
const LAST_T = 1_765_000_000;

function value(overrides: Partial<LatestValueWire> = {}): LatestValueWire {
  return {
    signal_id: SignalId.TempUpperA,
    t: LAST_T,
    quality: 'good',
    age_ms: 40,
    value: 2501,
    liveness: 'live',
    ...overrides,
  };
}

function latest(values: LatestValueWire[], level: Partial<LatestWire['level']> = {}): LatestWire {
  return {
    device_id: 'frdm-pilot-0001',
    server_time: SERVER_TIME,
    last_t: LAST_T,
    values,
    level: { status: 'ok', level_percent: 65.2, volume_l: 326_000, ...level },
  };
}

function badResponse(run: () => unknown): void {
  expect(run).toThrow(ApiError);
  try {
    run();
  } catch (error) {
    expect((error as ApiError).kind).toBe('bad-response');
  }
}

describe('scaled', () => {
  it('turns transmitted integers into engineering units without float noise', () => {
    expect(scaled(2501, 0.01)).toBe(25.01);
    expect(scaled(12_345, 0.001)).toBe(12.345);
    expect(scaled(7, 1)).toBe(7);
  });
});

describe('adaptLatest', () => {
  it('scales by the catalogue and takes the unit from it', () => {
    const result = adaptLatest(
      latest([value(), value({ signal_id: SignalId.LevelRadarLoopCurrent, value: 14_400 })]),
    );
    expect(result.signals[SignalId.TempUpperA]).toMatchObject({ value: 25.01, unit: 'degC' });
    expect(result.signals[SignalId.LevelRadarLoopCurrent]).toMatchObject({
      value: 14.4,
      unit: 'mA',
    });
  });

  it('passes a contact through as a boolean', () => {
    const result = adaptLatest(latest([value({ signal_id: SignalId.AlarmDryRun, value: true })]));
    expect(result.signals[SignalId.AlarmDryRun]).toMatchObject({ value: true, unit: 'bool' });
  });

  it('adds the scan age to the reading age, against the server clock', () => {
    const result = adaptLatest(latest([value({ t: LAST_T - 20, age_ms: 40 })]));
    expect(result.signals[SignalId.TempUpperA].age_ms).toBe(20_250 + 40);
  });

  it('keeps liveness as sent and has no age when the time is unknown', () => {
    const result = adaptLatest(
      latest([
        value({ liveness: 'stale' }),
        value({ signal_id: SignalId.TempUpperB, liveness: 'time-unknown' }),
      ]),
    );
    expect(result.signals[SignalId.TempUpperA].liveness).toBe('stale');
    expect(result.signals[SignalId.TempUpperB]).toMatchObject({
      liveness: 'time-unknown',
      age_ms: null,
    });
  });

  it.each([
    ['good', 'good'],
    ['stale', 'stale'],
    ['out_of_range', 'out-of-range'],
    ['fault', 'fault'],
    ['unconfigured', 'unconfigured'],
  ])('maps the quality %s to %s', (wire, shown) => {
    const result = adaptLatest(latest([value({ quality: wire })]));
    expect(result.signals[SignalId.TempUpperA].quality).toBe(shown);
  });

  it('keeps a value the quality has none for as null, never a substitute', () => {
    const result = adaptLatest(latest([value({ quality: 'fault', value: null })]));
    expect(result.signals[SignalId.TempUpperA].value).toBeNull();
  });

  it('does not invent a signal the backend did not send, and skips unknown ones', () => {
    const result = adaptLatest(latest([value(), value({ signal_id: 9002, value: 5 })]));
    expect(Object.keys(result.signals)).toEqual([String(SignalId.TempUpperA)]);
  });

  it('dates the response by the newest scan, not the server clock', () => {
    expect(adaptLatest(latest([])).timestamp_unix_ms).toBe(LAST_T * 1000);
    expect(adaptLatest({ ...latest([]), last_t: null }).timestamp_unix_ms).toBeNull();
  });

  it('gives level figures only when the status is ok', () => {
    expect(adaptLatest(latest([])).level).toEqual({
      level_pct: 65.2,
      volume_litres: 326_000,
      status: 'ok',
    });
    expect(adaptLatest(latest([], { status: 'stale' })).level).toEqual({
      level_pct: null,
      volume_litres: null,
      status: 'stale',
    });
  });

  it('refuses an unknown quality, liveness or level status', () => {
    badResponse(() => adaptLatest(latest([value({ quality: 'great' })])));
    badResponse(() => adaptLatest(latest([value({ liveness: 'fresh' })])));
    badResponse(() => adaptLatest(latest([], { status: 'fine' })));
    badResponse(() => adaptLatest(latest([value({ quality: 'toString' })])));
  });

  it('refuses a reply that is not a latest-values response', () => {
    badResponse(() => adaptLatest({} as LatestWire));
    badResponse(() => adaptLatest(null as unknown as LatestWire));
  });
});

function event(overrides: Partial<AlarmEventWire> = {}): AlarmEventWire {
  return {
    id: 7,
    t: LAST_T,
    threshold_id: 3,
    measure: 'signal',
    signal_id: SignalId.TempMiddleA,
    state: 'high',
    reason: null,
    value: 18_050,
    acknowledged: null,
    ...overrides,
  };
}

describe('adaptAlarms', () => {
  it('renames fields, converts seconds to ms and scales a signal value', () => {
    const [alarm] = adaptAlarms({ events: [event()], more: true }).alarms;
    expect(alarm).toEqual({
      event_id: 7,
      threshold_id: 3,
      signal_id: SignalId.TempMiddleA,
      value: 180.5,
      state: 'raised',
      reason: null,
      timestamp_unix_ms: LAST_T * 1000,
      acknowledged: null,
    });
    expect(adaptAlarms({ events: [], more: true }).more).toBe(true);
  });

  it('leaves a level-percent value and an unknown signal unscaled', () => {
    const level = adaptAlarms({ events: [event({ measure: 'level_percent', value: 92.5 })], more: false });
    expect(level.alarms[0].value).toBe(92.5);
    const unknown = adaptAlarms({ events: [event({ signal_id: 9002, value: 5 })], more: false });
    expect(unknown.alarms[0].value).toBe(5);
  });

  it.each([
    ['high', 'raised'],
    ['low', 'raised'],
    ['normal', 'cleared'],
    ['cannot_evaluate', 'cannot-evaluate'],
  ])('maps the state %s to %s', (wire, shown) => {
    const [alarm] = adaptAlarms({ events: [event({ state: wire })], more: false }).alarms;
    expect(alarm.state).toBe(shown);
  });

  it('keeps an alarm that could not be judged without a value, with its reason', () => {
    const [alarm] = adaptAlarms({
      events: [event({ state: 'cannot_evaluate', value: null, reason: 'stale' })],
      more: false,
    }).alarms;
    expect(alarm).toMatchObject({ state: 'cannot-evaluate', value: null, reason: 'stale' });
  });

  it('maps the acknowledgement', () => {
    const acknowledged = { subject: 'abc', role: 'operator', at: 1_765_000_100_000, note: 'seen' };
    const [alarm] = adaptAlarms({ events: [event({ acknowledged })], more: false }).alarms;
    expect(alarm.acknowledged).toEqual({
      sub: 'abc',
      role: 'operator',
      timestamp_unix_ms: 1_765_000_100_000,
      note: 'seen',
    });
  });

  it('refuses an unknown state or a reply without events', () => {
    badResponse(() => adaptAlarms({ events: [event({ state: 'odd' })], more: false }));
    badResponse(() => adaptAlarms({} as never));
  });
});

describe('adaptTrend', () => {
  const start = Date.parse('2026-12-08T10:00:00Z');
  const end = start + 3 * 60_000;
  const row = (
    minute: string,
    signal_id: number,
    avg: number | null,
    good = 60,
  ): ReadingMinuteWire => ({
    minute,
    signal_id,
    good_samples: good,
    avg_value: avg,
  });

  it('gives every minute of the range, oldest first, with the six series', () => {
    const points = adaptTrend([], start, end);
    expect(points.map((p) => p.timestampUnixMs)).toEqual([start, start + 60_000, start + 120_000]);
    expect(Object.keys(points[0].values)).toHaveLength(6);
    expect(Object.values(points[0].values).every((v) => v === null)).toBe(true);
  });

  it('scales the average and leaves gaps null, never zero', () => {
    const points = adaptTrend(
      [
        row('2026-12-08T10:01:00+00:00', SignalId.TempUpperA, 2500.4),
        row('2026-12-08T10:02:00Z', SignalId.TempUpperA, 2600, 0),
        row('2026-12-08T10:02:00Z', SignalId.TempUpperB, null),
        row('2026-12-08T10:02:00Z', SignalId.LevelRadarLoopCurrent, 12_000),
        row('2026-12-08T11:00:00Z', SignalId.TempUpperA, 2600),
      ],
      start,
      end,
    );
    expect(points[1].values['Upper A']).toBe(25);
    expect(points[2].values['Upper A']).toBeNull();
    expect(points[2].values['Upper B']).toBeNull();
    expect(points).toHaveLength(3);
  });

  it('refuses a minute it cannot read', () => {
    badResponse(() => adaptTrend([row('yesterday', SignalId.TempUpperA, 1)], start, end));
  });
});
