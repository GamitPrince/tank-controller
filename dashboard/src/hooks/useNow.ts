/**
 * A monotonic clock reading that advances on its own.
 *
 * The ages on screen have to count up between bodies, so something has to make
 * the screen re-render once a second. `performance.now()` is used rather than
 * `Date.now()` because a change to the tablet's wall clock, by hand or by its
 * own time service, must not move an age.
 */

import { useEffect, useState } from 'react';

/** One second: the scan period, so an age never looks stuck. */
export const TICK_MS = 1000;

export function monotonicNow(): number {
  return performance.now();
}

/** The monotonic clock, re-read every `tickMs`. */
export function useNow(tickMs: number = TICK_MS): number {
  const [now, setNow] = useState(monotonicNow);

  useEffect(() => {
    const timer = setInterval(() => setNow(monotonicNow()), tickMs);
    return () => clearInterval(timer);
  }, [tickMs]);

  return now;
}
