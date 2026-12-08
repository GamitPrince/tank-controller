import { describe, expect, it } from 'vitest';
import { RECENT_EVENT_COUNT, recentEventsFrom, sensorHealthFrom } from './derive';
import { SignalId } from './catalog';
import { buildAlarms } from '@/api/fixtures';
import { FIXED_NOW, latestFixture } from '@/test/render';
import type { AlarmEvent } from '@/api/types';

describe('sensorHealthFrom', () => {
  it('counts every sensor healthy when all are good and current', () => {
    expect(sensorHealthFrom(latestFixture())).toEqual({
      temperatureSensors: { healthy: 6, total: 6 },
      levelTransmitters: { healthy: 2, total: 2 },
      levelSwitches: { healthy: 2, total: 2 },
    });
  });

  it('does not count a faulted, stale, time-unknown or missing reading healthy', () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { quality: 'fault', value: null },
      [SignalId.TempUpperB]: { liveness: 'stale' },
      [SignalId.LevelRadarLoopCurrent]: { liveness: 'time-unknown' },
    });
    delete latest.signals[SignalId.LevelSwitchLowLow];
    const health = sensorHealthFrom(latest);
    expect(health.temperatureSensors.healthy).toBe(4);
    expect(health.levelTransmitters.healthy).toBe(1);
    expect(health.levelSwitches.healthy).toBe(1);
  });

  it('counts nothing healthy before any reading has arrived', () => {
    expect(sensorHealthFrom(null).temperatureSensors).toEqual({ healthy: 0, total: 6 });
  });
});

describe('recentEventsFrom', () => {
  it('lists the alarm events newest first, with acknowledgement', () => {
    const events = recentEventsFrom([...buildAlarms(FIXED_NOW)].reverse());
    expect(events.map((e) => e.id)).toEqual(['alarm-42', 'alarm-41', 'alarm-40']);
    expect(events[0]).toMatchObject({ kind: 'alarm_raised', message: 'Alarm raised' });
    expect(events[1]).toMatchObject({
      kind: 'alarm_cleared',
      message: 'Alarm cleared, acknowledged by operator',
    });
  });

  it('names an alarm that could not be evaluated, with its reason', () => {
    const base = buildAlarms(FIXED_NOW)[0];
    const odd: AlarmEvent = { ...base, signal_id: 9999, state: 'cannot-evaluate', reason: 'no_reading' };
    const [event] = recentEventsFrom([odd]);
    expect(event).toMatchObject({
      kind: 'alarm_unknown',
      signalLabel: '9999',
      message: 'Cannot evaluate (no reading)',
    });
    expect(recentEventsFrom([{ ...odd, reason: null }])[0].message).toBe('Cannot evaluate');
  });

  it('keeps only the newest few', () => {
    const base = buildAlarms(FIXED_NOW)[0];
    const many = Array.from({ length: 10 }, (_, i) => ({ ...base, event_id: i, timestamp_unix_ms: i }));
    expect(recentEventsFrom(many)).toHaveLength(RECENT_EVENT_COUNT);
  });
});
