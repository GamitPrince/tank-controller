/**
 * The one place a quality and a liveness become a colour and a word.
 *
 * Every screen reads the pair from here, so there is a single answer to "what
 * colour is this value, and what does the colour say". The order of the rules
 * is the point:
 *
 *   1. Liveness first. A value that is not current says nothing about the plant,
 *      whatever it reads, so it must not shout in red or reassure in green. It
 *      goes grey and the reason is printed next to it.
 *   2. Then a raised alarm. A contact can be perfectly good and still be
 *      reporting its own alarm: the sensor works and what it reports is bad.
 *   3. Then the quality of the reading itself.
 *
 * Colour never carries any of this alone (ADR-0008). Every state has a mark
 * that survives a black-and-white printout and a word that survives both.
 */

import type { Liveness, Quality } from '../api/types';
import type { ColorState } from '../theme/colors';

/** What one state is called, for the eye and for a screen reader. */
export interface StateCode {
  state: ColorState;
  /** A mark that does not rely on colour, per ADR-0008. */
  icon: string;
  /** The word next to the mark. */
  label: string;
}

const QUALITY_CODE: Record<Quality, StateCode> = {
  good: { state: 'good', icon: '✓', label: 'Good' },
  stale: { state: 'stale', icon: '—', label: 'Stale' },
  out_of_range: { state: 'warning', icon: '⚠', label: 'Out of range' },
  fault: { state: 'fault', icon: '✕', label: 'Fault' },
  unconfigured: { state: 'unknown', icon: '?', label: 'Not configured' },
};

const LIVENESS_LABEL: Record<Liveness, string> = {
  live: 'Live',
  stale: 'Not current',
  'time-unknown': 'Time not known',
};

/** The mark, word and colour a quality carries on its own. */
export function qualityCode(quality: Quality): StateCode {
  return QUALITY_CODE[quality];
}

/** What a liveness is called on screen. */
export function livenessLabel(liveness: Liveness): string {
  return LIVENESS_LABEL[liveness];
}

/**
 * Whether the value may be shown as a reading of now.
 *
 * Only `live` qualifies. That is what "never show stale data as live" means in
 * practice (AGENTS.md section 7).
 */
export function isCurrent(liveness: Liveness): boolean {
  return liveness === 'live';
}

/**
 * The colour and words for one value: liveness, then the alarm, then quality.
 *
 * The quality's own mark and word are kept when the value is not current, so
 * the operator still reads what the sensor said; only the colour is taken away,
 * because the colour is the part that would claim the reading is of now.
 */
export function codeFor(quality: Quality, liveness: Liveness, raised = false): StateCode {
  if (!isCurrent(liveness)) {
    return { ...QUALITY_CODE[quality], state: 'stale' };
  }
  if (raised) {
    return { ...QUALITY_CODE[quality], state: 'fault' };
  }
  return QUALITY_CODE[quality];
}

/** Every quality and liveness, so a test or a legend need not repeat the lists. */
export const ALL_QUALITIES: readonly Quality[] = [
  'good',
  'stale',
  'out_of_range',
  'fault',
  'unconfigured',
];

export const ALL_LIVENESSES: readonly Liveness[] = ['live', 'stale', 'time-unknown'];
