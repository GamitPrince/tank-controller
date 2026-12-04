/**
 * Judging a stored reading against the clock the browser can see.
 *
 * The backend judges liveness when it answers (S-083), so `liveness` in the
 * body is true of the moment the body was made and of no moment after it. While
 * the connection is down the body stops being replaced but its age keeps
 * growing, so a screen that trusted that field would go on calling a reading
 * live for as long as the dropout lasted. That is exactly what AGENTS.md section
 * 7 forbids, and S-125 criterion 5 names it: never show stale data as live
 * during disconnection.
 *
 * So the screens never read `liveness` directly. They pass it through
 * `effectiveLiveness`, which may only make a value less current, never more:
 *
 *   - `time-unknown` stays `time-unknown`. The device's clock is not set, and
 *     no amount of waiting tells us when the reading was taken.
 *   - anything at or past the allowance becomes `stale`, whatever the backend
 *     said when it answered.
 *   - `stale` never becomes `live` again. Only a fresh body can do that, and a
 *     fresh body brings its own judgement.
 *
 * The clock used is the backend's, carried forward by how long the browser has
 * been holding the body. Using the browser's own wall clock instead would let a
 * tablet whose time is wrong decide that a good reading is stale, or worse that
 * a stale one is live.
 */

import type { Latest, Liveness } from '../api/types';
import { ageAt } from './present';

/**
 * How old a reading may be and still count as current, in seconds.
 *
 * S-125 criterion 3 sets 15 s for Phase 1, which matches the backend's own
 * default allowance of 14 s plus the one-second scan period
 * (`tankapi.liveness.ALLOWANCE_S`). Making it configurable per signal from the
 * signal list is Phase 2. [Confirm]
 */
export const STALE_ALLOWANCE_S = 15;

const MS_PER_S = 1000;

/**
 * The liveness to show, which is the backend's judgement or a worse one.
 *
 * `ageMs` is how old the reading is now, by the backend's clock carried forward
 * (`serverNow`, then `ageAt`).
 */
export function effectiveLiveness(
  reported: Liveness,
  ageMs: number,
  allowanceS: number = STALE_ALLOWANCE_S,
): Liveness {
  if (reported === 'time-unknown') {
    return 'time-unknown';
  }
  if (ageMs >= allowanceS * MS_PER_S) {
    return 'stale';
  }
  return reported;
}

/**
 * The backend's clock now, in Unix seconds.
 *
 * `server_time` is what the backend's clock read when it made the body;
 * `heldMs` is how long the browser has had it, measured with a monotonic clock
 * so that a change to the tablet's wall clock cannot move it.
 */
export function serverNow(latest: Latest, heldMs: number): number {
  return latest.server_time + heldMs / MS_PER_S;
}

/** One reading's age and the liveness to show for it, judged together. */
export interface Judged {
  ageMs: number;
  liveness: Liveness;
}

/** Judge one reading of a body the browser has held for `heldMs`. */
export function judgeReading(
  latest: Latest,
  scanTimeS: number,
  reportedLiveness: Liveness,
  readingAgeMs: number,
  heldMs: number,
  allowanceS: number = STALE_ALLOWANCE_S,
): Judged {
  const ageMs = ageAt(scanTimeS, readingAgeMs, serverNow(latest, heldMs));
  return { ageMs, liveness: effectiveLiveness(reportedLiveness, ageMs, allowanceS) };
}

/**
 * Judge the device as a whole: how old its newest scan is and whether it counts.
 *
 * A device whose newest scan has no known time stays `time-unknown`. One with no
 * timed scan at all has no age to show.
 */
export function judgeDevice(
  latest: Latest,
  heldMs: number,
  allowanceS: number = STALE_ALLOWANCE_S,
): Judged {
  if (latest.last_t === null) {
    // No timed scan at all, so there is no age to show and nothing can be
    // current. The backend already answers `stale` or `time-unknown` here.
    const liveness = latest.device === 'time-unknown' ? 'time-unknown' : 'stale';
    return { ageMs: Number.POSITIVE_INFINITY, liveness };
  }
  const ageMs = Math.max(0, (serverNow(latest, heldMs) - latest.last_t) * MS_PER_S);
  return { ageMs, liveness: effectiveLiveness(latest.device, ageMs, allowanceS) };
}
