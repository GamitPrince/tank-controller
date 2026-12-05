// The figures on the headline row, worked out from the newest readings.
//
// All of it is pure, so the rules below are tested directly rather than
// through a rendered screen.

import type { LatestResponse } from '@/api/types';
import type { SignalState } from '@/theme/colors';
import { signals, temperatureIds } from './catalog';
import { resolveState } from './present';

export interface Summary {
  state: SignalState;
  word: string;
  text: string;
}

/** A reading only counts towards a figure when it is good and current. */
function isUsable(latest: LatestResponse, signalId: number): boolean {
  const reading = latest.signals[signalId];
  if (!reading || reading.value === null) return false;
  return resolveState(reading.quality, reading.liveness) === 'good';
}

/**
 * Mean product temperature across the PT100s that are reporting.
 *
 * A failed sensor is left out of the mean rather than counted as zero or
 * filled in from its pair, and the caller is told how many were left out so
 * the screen can say the figure is based on fewer sensors.
 */
export function averageTemperature(latest: LatestResponse): {
  mean: number | null;
  used: number;
  total: number;
} {
  const usable = temperatureIds.filter((id) => isUsable(latest, id));
  const total = temperatureIds.length;

  if (usable.length === 0) return { mean: null, used: 0, total };

  const sum = usable.reduce((running, id) => running + Number(latest.signals[id].value), 0);
  return { mean: sum / usable.length, used: usable.length, total };
}

/** How many of the device's signals are reporting a trustworthy value. */
export function reportingSignalCount(latest: LatestResponse): { healthy: number; total: number } {
  const healthy = signals.filter((signal) => isUsable(latest, signal.id)).length;
  return { healthy, total: signals.length };
}

export function levelSummary(latest: LatestResponse): Summary {
  const pct = latest.level.level_pct;
  if (pct === null) {
    return { state: 'unknown', word: 'Not known', text: '—' };
  }
  return { state: 'good', word: 'Normal', text: `${pct.toFixed(1)}%` };
}

export function temperatureSummary(latest: LatestResponse): Summary {
  const { mean, used, total } = averageTemperature(latest);

  if (mean === null) {
    return { state: 'fault', word: 'No sensors reporting', text: '—' };
  }

  // A mean over fewer sensors than the tank has is still shown, but it is
  // labelled so nobody reads it as the full picture.
  const complete = used === total;
  return {
    state: complete ? 'good' : 'warning',
    word: complete ? 'All sensors' : `${used} of ${total} sensors`,
    text: `${mean.toFixed(1)} °C`,
  };
}

export function sensorCountSummary(latest: LatestResponse): Summary {
  const { healthy, total } = reportingSignalCount(latest);
  const complete = healthy === total;
  return {
    state: complete ? 'good' : 'warning',
    word: complete ? 'All reporting' : 'Some not reporting',
    text: `${healthy}/${total}`,
  };
}

export function alarmCountSummary(raisedCount: number): Summary {
  return {
    state: raisedCount === 0 ? 'good' : 'fault',
    word: raisedCount === 0 ? 'All clear' : 'Needs attention',
    text: String(raisedCount),
  };
}
