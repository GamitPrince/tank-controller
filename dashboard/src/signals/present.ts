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
import { colors } from '../theme/colors';
import type { SignalSpec } from './catalog';

/** The qualities the backend sends no value for (`records.QUALITIES_WITHOUT_VALUE`). */
const QUALITIES_WITHOUT_VALUE: readonly Quality[] = ['fault', 'unconfigured'];

/** What a value's state is called, for the eye and for a screen reader. */
export interface QualityPresentation {
  /** A mark that does not rely on colour, per ADR-0008. */
  icon: string;
  /** The word next to the mark. */
  text: string;
  foreground: string;
  surface: string;
}

const QUALITY_PRESENTATION: Record<Quality, QualityPresentation> = {
  good: { icon: '✓', text: 'Good', foreground: colors.good, surface: colors.goodSurface },
  stale: { icon: '—', text: 'Stale', foreground: colors.stale, surface: colors.staleSurface },
  out_of_range: {
    icon: '⚠',
    text: 'Out of range',
    foreground: colors.warning,
    surface: colors.warningSurface,
  },
  fault: { icon: '✕', text: 'Fault', foreground: colors.fault, surface: colors.faultSurface },
  unconfigured: {
    icon: '?',
    text: 'Not configured',
    foreground: colors.unknown,
    surface: colors.staleSurface,
  },
};

const LIVENESS_TEXT: Record<Liveness, string> = {
  live: 'Live',
  stale: 'Not current',
  'time-unknown': 'Time not known',
};

export function qualityPresentation(quality: Quality): QualityPresentation {
  return QUALITY_PRESENTATION[quality];
}

export function livenessText(liveness: Liveness): string {
  return LIVENESS_TEXT[liveness];
}

/**
 * Whether the value may be shown as a reading of now.
 *
 * Only `live` qualifies. Anything else is shown with its figure dimmed and
 * labelled, which is what "never show stale data as live" means in practice.
 */
export function isCurrent(liveness: Liveness): boolean {
  return liveness === 'live';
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
): QualityPresentation {
  if (!isCurrent(liveness)) {
    return {
      ...QUALITY_PRESENTATION[quality],
      foreground: colors.stale,
      surface: colors.staleSurface,
    };
  }
  if (raised) {
    return {
      ...QUALITY_PRESENTATION[quality],
      foreground: colors.fault,
      surface: colors.faultSurface,
    };
  }
  return QUALITY_PRESENTATION[quality];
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
