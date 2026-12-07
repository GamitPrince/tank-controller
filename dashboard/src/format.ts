// Number and time formatting.
//
// Everything on screen is formatted through here against one pinned locale.
// Taking the host's locale instead would mean a figure rendered differently
// on a developer's machine, on CI and on the panel at the plant: 325000
// groups as "3,25,000" under en-IN and "325,000" under en-GB, and a test
// asserting either would pass on one machine and fail on another.
//
// [Confirm] en-GB is a placeholder chosen for grouping and a 24-hour clock,
// not a decision about who reads this screen. If the dashboard should follow
// the operator's own locale, this constant is the one place to change.

export const DISPLAY_LOCALE = 'en-GB';

/** A whole number with thousands separators, e.g. 325,000. */
export function formatInteger(value: number): string {
  return new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 0 }).format(value);
}

/** A clock time, to the second. */
export function formatTimeOfDay(timestampUnixMs: number): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(timestampUnixMs);
}

/** A clock time to the minute, for an axis tick. */
export function formatHourAndMinute(timestampUnixMs: number): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(timestampUnixMs);
}

/** A day without a time, for an axis tick spanning more than a day. */
export function formatDay(timestampUnixMs: number): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'short',
  }).format(timestampUnixMs);
}

/** A date and time together, for a row in a history table. */
export function formatDateAndTime(timestampUnixMs: number): string {
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(timestampUnixMs);
}
