/**
 * How long to wait before trying the backend again.
 *
 * S-125 criterion 5: reconnect on a network dropout with exponential backoff
 * capped at 30 s. The delay doubles from the polling interval so a backend that
 * is briefly busy is retried quickly, while a long outage settles into one
 * attempt every 30 s instead of hammering a site's 4G link.
 */

/** The longest wait between attempts, in milliseconds. */
export const MAX_BACKOFF_MS = 30_000;

/**
 * The wait after `failures` consecutive failures, counting the first as 1.
 *
 * Deterministic on purpose: one tablet per tank means there is no thundering
 * herd to spread out, and a fixed sequence is what the tests check.
 */
export function backoffMs(
  failures: number,
  baseMs: number,
  maxMs: number = MAX_BACKOFF_MS,
): number {
  if (failures <= 0) {
    return baseMs;
  }
  const doubled = baseMs * 2 ** (failures - 1);
  return Math.min(doubled, maxMs);
}
