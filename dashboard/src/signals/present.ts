/**
 * The rules that turn one `LatestValue` into what a tile shows.
 *
 * Two rules from AGENTS.md section 7 are the whole point of this module, so
 * they live here rather than in a component and are tested on their own:
 *
 *   - Never show stale data as live. A value is shown as current only when its
 *     liveness is `live`; `stale` and `time-unknown` are said in words and in
 *     colour, and the figure stays on screen marked as not current rather than
 *     passing for a reading taken now.
 *   - A failed sensor is flagged and excluded, never silently replaced. A
 *     quality that carries no value shows no figure at all.
 */

import type { Liveness, Quality, TankLevel } from '../api/types';
import type { ColorState, Palette, StateRoles } from '../theme/colors';
import { colors, statePalette } from '../theme/colors';
import type { StateCode } from '../utils/colorMapping';
import { codeFor, isCurrent, livenessLabel, qualityCode } from '../utils/colorMapping';
import type { SignalSpec } from './catalog';

export { isCurrent };

/** The qualities the backend sends no value for (`records.QUALITIES_WITHOUT_VALUE`). */
const QUALITIES_WITHOUT_VALUE: readonly Quality[] = ['fault', 'unconfigured'];

/**
 * What a value's state is called, for the eye and for a screen reader.
 *
 * The mark, the word and the colour all come from `utils/colorMapping.ts` and
 * `theme/colors.ts` (S-126), so the screens and this module cannot drift into
 * two different answers for the same reading.
 */
export interface QualityPresentation extends StateRoles {
  /** Which of the five states this resolved to. */
  state: ColorState;
  /** A mark that does not rely on colour, per ADR-0008. */
  icon: string;
  /** The word next to the mark. */
  text: string;
  /** The state's own colour as text. An alias of `ink`, kept for S-125. */
  foreground: string;
}

function present(code: StateCode, palette: Palette): QualityPresentation {
  const roles = statePalette(code.state, palette);
  return {
    ...roles,
    state: code.state,
    icon: code.icon,
    text: code.label,
    foreground: roles.ink,
  };
}

export function qualityPresentation(
  quality: Quality,
  palette: Palette = colors,
): QualityPresentation {
  return present(qualityCode(quality), palette);
}

export function livenessText(liveness: Liveness): string {
  return livenessLabel(liveness);
}

/**
 * Whether a contact is reporting its own alarm.
 *
 * The safety-chain and alarm channels are normally closed, so `true` is the
 * trip or the alarm and never the healthy state. A reading can be perfectly
 * good and still be an alarm: the sensor is working and what it reports is bad.
 * The quality alone therefore cannot colour these tiles, or a tripped dry-run
 * contact would sit in the same healthy green as the contacts beside it reading
 * Normal, which is exactly the mix-up a plant floor cannot afford.
 */
export function isRaised(
  signal: SignalSpec,
  quality: Quality,
  value: number | boolean | null,
): boolean {
  if (signal.signalClass !== 'alarm' && signal.signalClass !== 'safety_chain') {
    return false;
  }
  if (!hasValue(quality) || value === null) {
    return false;
  }
  return value === true;
}

/**
 * The colours a tile wears: liveness first, then the alarm state, then quality.
 *
 * Liveness comes first because a value that is not current says nothing about
 * the plant, whatever it reads, and must not shout in red or reassure in green.
 */
export function tilePalette(
  quality: Quality,
  liveness: Liveness,
  raised = false,
  palette: Palette = colors,
): QualityPresentation {
  return present(codeFor(quality, liveness, raised), palette);
}

/** Whether this quality carries a value at all. */
export function hasValue(quality: Quality): boolean {
  return !QUALITIES_WITHOUT_VALUE.includes(quality);
}

/**
 * The figure to print, or null when there is none to print.
 *
 * Null means the tile shows the quality instead of a number: the reading was
 * not taken, so nothing is invented in its place.
 */
export function formatValue(
  signal: SignalSpec,
  quality: Quality,
  value: number | boolean | null,
): string | null {
  if (!hasValue(quality) || value === null) {
    return null;
  }
  if (signal.kind === 'boolean') {
    const [whenTrue, whenFalse] = signal.words ?? ['True', 'False'];
    return value ? whenTrue : whenFalse;
  }
  if (typeof value === 'boolean') {
    return null;
  }
  return (value * signal.scale).toFixed(signal.decimals);
}

const MS_PER_S = 1000;
const S_PER_MIN = 60;
const S_PER_HOUR = 3600;

/**
 * How long ago the reading was taken, in words.
 *
 * `age_ms` is the device's own figure for the reading inside its scan; the
 * caller adds how long ago the scan itself was, so the operator reads one age
 * rather than two.
 */
export function formatAge(ageMs: number | null): string {
  if (ageMs === null || !Number.isFinite(ageMs)) {
    return 'age unknown';
  }
  const seconds = Math.max(0, Math.round(ageMs / MS_PER_S));
  if (seconds < S_PER_MIN) {
    return `${seconds} s ago`;
  }
  if (seconds < S_PER_HOUR) {
    return `${Math.floor(seconds / S_PER_MIN)} min ago`;
  }
  return `${Math.floor(seconds / S_PER_HOUR)} h ago`;
}

/**
 * The age of a reading judged against a clock, in milliseconds.
 *
 * The scan's time is Unix seconds and `age_ms` is the reading's own age inside
 * that scan, so the two add. A scan stamped in the future gives a negative
 * figure, which is clamped to zero rather than shown as a reading from ahead.
 */
export function ageAt(scanTimeS: number, readingAgeMs: number, nowS: number): number {
  return Math.max(0, (nowS - scanTimeS) * MS_PER_S + readingAgeMs);
}

/**
 * The level percentage to draw, or null when there is none to stand behind.
 *
 * The figure is drawn only when the cloud computed one (`status` is `ok`) and
 * the radar reading behind it is still current. Drawing a level from a stale
 * reading would be the same mistake as showing a stale value as live, in a form
 * that is read at a glance from across a plant floor.
 */
export function fillPercent(level: TankLevel, levelLiveness: Liveness | null): number | null {
  if (
    level.status !== 'ok' ||
    level.level_percent === null ||
    level.level_percent === undefined
  ) {
    return null;
  }
  if (levelLiveness === null || !isCurrent(levelLiveness)) {
    return null;
  }
  return Math.min(100, Math.max(0, level.level_percent));
}
