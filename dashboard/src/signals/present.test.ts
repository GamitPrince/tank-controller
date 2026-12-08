import { describe, expect, it } from 'vitest';
import { formatAge, NO_VALUE, present, resolveState } from './present';
import { SignalId } from './catalog';
import type { Liveness, Quality, SignalReading } from '@/api/types';

const QUALITIES: Quality[] = ['good', 'out-of-range', 'failed-sensor', 'fault', 'unconfigured'];
const LIVENESSES: Liveness[] = ['live', 'stale', 'time-unknown'];

function reading(patch: Partial<SignalReading> = {}): SignalReading {
  return { value: 91.4, quality: 'good', age_ms: 240, liveness: 'live', unit: 'degC', ...patch };
}

describe('resolveState', () => {
  it('maps each quality to a state when the reading is current', () => {
    expect(resolveState('good', 'live')).toBe('good');
    expect(resolveState('out-of-range', 'live')).toBe('warning');
    expect(resolveState('failed-sensor', 'live')).toBe('fault');
    expect(resolveState('fault', 'live')).toBe('fault');
    expect(resolveState('unconfigured', 'live')).toBe('unknown');
    // The device's own stale flag is never shown as a current reading.
    expect(resolveState('stale', 'live')).toBe('stale');
  });

  // The rule that matters most: a fault the device stopped reporting must not
  // keep showing as a fault happening now.
  it('lets a reading that is not current win over its quality', () => {
    for (const quality of QUALITIES) {
      expect(resolveState(quality, 'stale')).toBe('stale');
      expect(resolveState(quality, 'time-unknown')).toBe('unknown');
    }
  });

  it('covers every quality and liveness pair', () => {
    for (const quality of QUALITIES) {
      for (const liveness of LIVENESSES) {
        expect(resolveState(quality, liveness)).toBeTypeOf('string');
      }
    }
  });
});

describe('present', () => {
  it('formats a temperature with its unit', () => {
    const shown = present(SignalId.TempMiddleA, reading({ value: 91.44 }));
    expect(shown.text).toBe('91.4 °C');
    expect(shown.state).toBe('good');
    expect(shown.word).toBe('Normal');
  });

  it('formats a loop current with its unit', () => {
    const shown = present(
      SignalId.LevelRadarLoopCurrent,
      reading({ value: 14.4, unit: 'mA' }),
    );
    expect(shown.text).toBe('14.40 mA');
  });

  it('withholds the figure of a reading that is not current', () => {
    const shown = present(SignalId.TempMiddleA, reading({ liveness: 'stale', age_ms: 30_000 }));
    expect(shown.text).toBe(NO_VALUE);
    expect(shown.state).toBe('stale');
    expect(shown.dashedEdge).toBe(true);
  });

  it('withholds the figure when the device did not know the time', () => {
    const shown = present(SignalId.TempMiddleA, reading({ liveness: 'time-unknown', age_ms: null }));
    expect(shown.text).toBe(NO_VALUE);
    expect(shown.ageText).toBeNull();
    expect(shown.dashedEdge).toBe(true);
  });

  it('shows a dash rather than a figure for a failed sensor', () => {
    const shown = present(SignalId.TempMiddleA, reading({ value: null, quality: 'failed-sensor' }));
    expect(shown.text).toBe(NO_VALUE);
    expect(shown.state).toBe('fault');
  });

  // A red badge reading "Good" contradicts itself, so a standing contact says
  // "Alarm" and the sensor's own health is reported elsewhere.
  it('reads a standing alarm contact as an alarm, not as good', () => {
    const shown = present(SignalId.AlarmDryRun, reading({ value: true, unit: 'bool' }));
    expect(shown.word).toBe('Alarm');
    expect(shown.state).toBe('fault');
    expect(shown.text).toBe('Active');
  });

  it('reads a standing trip contact as an alarm', () => {
    const shown = present(SignalId.LevelSwitchHighHigh, reading({ value: true, unit: 'bool' }));
    expect(shown.word).toBe('Alarm');
    expect(shown.state).toBe('fault');
  });

  it('reads a clear alarm contact as normal', () => {
    const shown = present(SignalId.AlarmDryRun, reading({ value: false, unit: 'bool' }));
    expect(shown.word).toBe('Normal');
    expect(shown.state).toBe('good');
    expect(shown.text).toBe('Clear');
  });

  // An open equipment contact means "not running", which is not an alarm.
  it('reads equipment status in running terms, not alarm terms', () => {
    const running = present(SignalId.StatusInletPump, reading({ value: true, unit: 'bool' }));
    expect(running.text).toBe('Running');
    expect(running.state).toBe('good');

    const stopped = present(SignalId.StatusInletPump, reading({ value: false, unit: 'bool' }));
    expect(stopped.text).toBe('Stopped');
    expect(stopped.state).toBe('good');
  });

  it('does not call a stale alarm contact an alarm', () => {
    const shown = present(
      SignalId.AlarmDryRun,
      reading({ value: true, unit: 'bool', liveness: 'stale' }),
    );
    expect(shown.state).toBe('stale');
    expect(shown.word).not.toBe('Alarm');
  });

  it('falls back to the plain value for a signal it does not know', () => {
    const shown = present(9999, reading({ value: 7, unit: 'things' }));
    expect(shown.text).toBe('7');
  });

  it('names a boolean on an unknown signal without equipment wording', () => {
    const shown = present(9999, reading({ value: true, unit: 'bool' }));
    expect(shown.text).toBe('Active');
  });
});

describe('formatAge', () => {
  it('reports a sub-second age as just now', () => {
    expect(formatAge(240)).toBe('just now');
  });

  it('reports seconds, minutes and hours', () => {
    expect(formatAge(5_000)).toBe('5 s ago');
    expect(formatAge(90_000)).toBe('1 min ago');
    expect(formatAge(2 * 60 * 60_000)).toBe('2 h ago');
  });

  it('reports nothing when the age is not known', () => {
    expect(formatAge(null)).toBeNull();
  });
});
