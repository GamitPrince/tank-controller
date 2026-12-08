// Turning a reading into what a screen shows.
//
// This is the one place a quality and a liveness become a state, a word and a
// formatted figure. Everything on a screen goes through it, so the rules
// below hold everywhere rather than being re-decided per component.
//
// Precedence, strictest first:
//   1. Not current wins outright. A reading the device has not refreshed is
//      shown as stale whatever its quality said, because showing a stale
//      fault in live red claims the fault is happening now (AGENTS.md
//      section 7: never show stale data as live).
//   2. Then the quality itself.
//
// A failed sensor is flagged and its value withheld, never replaced with a
// guess or the last good figure.

import type { Liveness, Quality, SignalReading } from '@/api/types';
import { stateNeedsDashedEdge, stateWord, type SignalState } from '@/theme/colors';
import { signalById } from './catalog';

export interface PresentedReading {
  state: SignalState;
  /** The state as a word, so colour is never the only carrier. */
  word: string;
  /** The figure to print, or a dash when there is nothing trustworthy. */
  text: string;
  /** True when the state must also carry a dashed edge. */
  dashedEdge: boolean;
  /** Age as a phrase, or null when the age is not known. */
  ageText: string | null;
}

/** Shown in place of a figure that cannot be trusted. An em dash, not a zero. */
export const NO_VALUE = '—';

const qualityState: Record<Quality, SignalState> = {
  good: 'good',
  // The device's own flag that it did not refresh the reading: not current.
  stale: 'stale',
  'out-of-range': 'warning',
  'failed-sensor': 'fault',
  fault: 'fault',
  unconfigured: 'unknown',
};

export function resolveState(quality: Quality, liveness: Liveness): SignalState {
  if (liveness === 'stale') return 'stale';
  if (liveness === 'time-unknown') return 'unknown';
  return qualityState[quality];
}

export function formatAge(ageMs: number | null): string | null {
  if (ageMs === null) return null;
  if (ageMs < 1_000) return 'just now';
  const seconds = Math.floor(ageMs / 1_000);
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

function formatValue(reading: SignalReading, signalId: number): string {
  if (reading.value === null) return NO_VALUE;

  if (typeof reading.value === 'boolean') {
    const definition = signalById(signalId);
    // A digital contact reads as a condition, not as a number. Which words
    // suit it depend on what a true means on that channel.
    if (definition?.group === 'equipment_status') {
      return reading.value ? 'Running' : 'Stopped';
    }
    return reading.value ? 'Active' : 'Clear';
  }

  if (reading.unit === 'degC') return `${reading.value.toFixed(1)} °C`;
  if (reading.unit === 'mA') return `${reading.value.toFixed(2)} mA`;
  return String(reading.value);
}

export function present(signalId: number, reading: SignalReading): PresentedReading {
  const state = resolveState(reading.quality, reading.liveness);

  // A standing alarm or trip contact reads "Alarm", not the sensor's own
  // health: a red badge reading "Good" contradicts itself at a glance.
  const definition = signalById(signalId);
  const isAlarmContact =
    definition?.group === 'alarm' || definition?.group === 'safety_chain';
  const raised = isAlarmContact && reading.value === true && state === 'good';

  const effectiveState: SignalState = raised ? 'fault' : state;
  const word = raised ? 'Alarm' : stateWord(effectiveState);

  // A reading that is not current shows no figure: the figure would be read
  // as the plant's condition now.
  const text =
    state === 'stale' || state === 'unknown' ? NO_VALUE : formatValue(reading, signalId);

  return {
    state: effectiveState,
    word,
    text,
    dashedEdge: stateNeedsDashedEdge(state),
    ageText: formatAge(reading.age_ms),
  };
}
