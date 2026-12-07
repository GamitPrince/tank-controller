import { describe, expect, it } from 'vitest';
import {
  alarmCountSummary,
  averageTemperature,
  levelSummary,
  reportingSignalCount,
  sensorCountSummary,
  temperatureSummary,
} from './summary';
import { SignalId, temperatureIds } from './catalog';
import { latestFixture } from '@/test/render';

describe('averageTemperature', () => {
  it('averages the six PT100s when all of them are reporting', () => {
    const { mean, used, total } = averageTemperature(latestFixture());
    expect(used).toBe(6);
    expect(total).toBe(6);
    expect(mean).toBeCloseTo((85.5 + 84.2 + 92.1 + 91.8 + 78.5 + 79.2) / 6, 5);
  });

  // A failed sensor is excluded, never counted as zero and never replaced by
  // the reading of the sensor it is paired with.
  it('leaves a failed sensor out of the mean rather than counting it as zero', () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { value: null, quality: 'failed-sensor' },
    });
    const { mean, used } = averageTemperature(latest);
    expect(used).toBe(5);
    expect(mean).toBeCloseTo((84.2 + 92.1 + 91.8 + 78.5 + 79.2) / 5, 5);
  });

  it('leaves out a reading that is no longer current', () => {
    const latest = latestFixture({
      [SignalId.TempBottomB]: { liveness: 'stale', age_ms: 60_000 },
    });
    expect(averageTemperature(latest).used).toBe(5);
  });

  it('reports no mean at all when every sensor has gone', () => {
    const overrides = Object.fromEntries(
      temperatureIds.map((id) => [id, { value: null, quality: 'failed-sensor' as const }]),
    );
    const { mean, used } = averageTemperature(latestFixture(overrides));
    expect(mean).toBeNull();
    expect(used).toBe(0);
  });
});

describe('temperatureSummary', () => {
  it('says all sensors when the mean covers the whole tank', () => {
    const summary = temperatureSummary(latestFixture());
    expect(summary.state).toBe('good');
    expect(summary.word).toBe('All sensors');
    expect(summary.text).toMatch(/°C$/);
  });

  // A mean over fewer sensors is still useful, but it must not read as the
  // full picture.
  it('warns, and says how many, when the mean covers fewer sensors', () => {
    const latest = latestFixture({
      [SignalId.TempUpperA]: { value: null, quality: 'failed-sensor' },
    });
    const summary = temperatureSummary(latest);
    expect(summary.state).toBe('warning');
    expect(summary.word).toBe('5 of 6 sensors');
  });

  it('reports a fault, and no figure, when nothing is reporting', () => {
    const overrides = Object.fromEntries(
      temperatureIds.map((id) => [id, { value: null, quality: 'failed-sensor' as const }]),
    );
    const summary = temperatureSummary(latestFixture(overrides));
    expect(summary.state).toBe('fault');
    expect(summary.text).toBe('—');
  });
});

describe('levelSummary', () => {
  it('shows the percentage the cloud computed', () => {
    const summary = levelSummary(latestFixture());
    expect(summary.text).toBe('65.0%');
    expect(summary.state).toBe('good');
  });

  it('shows no percentage when the cloud could not compute one', () => {
    const latest = latestFixture();
    latest.level = { level_pct: null, volume_litres: null };
    const summary = levelSummary(latest);
    expect(summary.text).toBe('—');
    expect(summary.state).toBe('unknown');
  });
});

describe('reportingSignalCount', () => {
  it('counts every signal when all of them are good', () => {
    const { healthy, total } = reportingSignalCount(latestFixture());
    expect(healthy).toBe(total);
    expect(total).toBe(23);
  });

  it('counts out a signal that is not reporting', () => {
    const latest = latestFixture({
      [SignalId.LevelPressureLoopCurrent]: { value: null, quality: 'fault' },
    });
    const { healthy, total } = reportingSignalCount(latest);
    expect(healthy).toBe(total - 1);
  });
});

describe('sensorCountSummary', () => {
  it('says all reporting when nothing is missing', () => {
    const summary = sensorCountSummary(latestFixture());
    expect(summary.state).toBe('good');
    expect(summary.word).toBe('All reporting');
  });

  it('warns when something is not reporting', () => {
    const latest = latestFixture({
      [SignalId.StatusMainHeater]: { value: null, quality: 'fault' },
    });
    const summary = sensorCountSummary(latest);
    expect(summary.state).toBe('warning');
    expect(summary.text).toBe('22/23');
  });
});

describe('alarmCountSummary', () => {
  it('reads all clear at zero', () => {
    expect(alarmCountSummary(0)).toMatchObject({ state: 'good', word: 'All clear', text: '0' });
  });

  it('reads as a fault once an alarm is standing', () => {
    expect(alarmCountSummary(2)).toMatchObject({ state: 'fault', text: '2' });
  });
});
