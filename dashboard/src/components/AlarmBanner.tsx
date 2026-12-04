/**
 * The standing alarms, across the top of the screen.
 *
 * These are the cloud's own advisory reports against each tank's thresholds
 * (S-090), not the plant's hardwired chain. The banner says so, because an
 * operator must not read it as evidence that a trip has or has not acted: the
 * hardwired chain acts on its own and this screen only ever reads it
 * (AGENTS.md section 1).
 *
 * Only alarms standing now are listed (`standingAlarms`). A cleared one belongs
 * to the history view (S-091). Acknowledging is S-093 and is not wired up here,
 * so the banner shows who acknowledged an alarm but offers no button yet.
 */

import type { CSSProperties } from 'react';

import type { AlarmClass, AlarmEvent } from '../api/types';
import { signalById } from '../signals/catalog';
import { colors } from '../theme/colors';

const CLASS_STYLE: Record<AlarmClass, { surface: string; foreground: string; word: string }> = {
  critical: { surface: colors.faultSurface, foreground: colors.fault, word: 'Critical' },
  warning: { surface: colors.warningSurface, foreground: colors.warning, word: 'Warning' },
  advisory: { surface: colors.surfaceSunken, foreground: colors.textMuted, word: 'Advisory' },
};

const STATE_WORD: Record<AlarmEvent['state'], string> = {
  normal: 'Normal',
  high: 'Above limit',
  low: 'Below limit',
  cannot_evaluate: 'Cannot evaluate',
};

const REASON_WORD: Record<NonNullable<AlarmEvent['reason']>, string> = {
  no_reading: 'no reading',
  fault: 'sensor fault',
  unconfigured: 'not configured',
  stale: 'reading not current',
  time_unknown: 'time not known',
  out_of_range: 'out of range',
};

export interface AlarmBannerProps {
  /** The alarms standing now, newest first. */
  standing: readonly AlarmEvent[];
  loading: boolean;
  error: string | null;
}

export function AlarmBanner({ standing, loading, error }: AlarmBannerProps) {
  if (error !== null) {
    return (
      <section
        style={{
          ...bannerStyle,
          background: colors.warningSurface,
          borderColor: colors.warning,
        }}
        data-testid="alarm-banner"
        aria-label="Alarms"
      >
        <p style={{ ...headingStyle, color: colors.warning }}>
          Alarm list unavailable {'—'} {error}
        </p>
      </section>
    );
  }

  if (loading) {
    return (
      <section style={bannerStyle} data-testid="alarm-banner" aria-label="Alarms">
        <p style={headingStyle}>Loading alarms{'…'}</p>
      </section>
    );
  }

  if (standing.length === 0) {
    return (
      <section
        style={{ ...bannerStyle, background: colors.goodSurface, borderColor: colors.good }}
        data-testid="alarm-banner"
        data-standing="0"
        aria-label="Alarms"
      >
        <p style={{ ...headingStyle, color: colors.good }}>
          <span aria-hidden="true">{'✓'} </span>
          No standing alarms
        </p>
      </section>
    );
  }

  return (
    <section
      style={{ ...bannerStyle, background: colors.faultSurface, borderColor: colors.fault }}
      data-testid="alarm-banner"
      data-standing={String(standing.length)}
      aria-label="Alarms"
      // The list changes without the operator doing anything, so it is
      // announced rather than only redrawn.
      role="region"
      aria-live="polite"
    >
      <p style={{ ...headingStyle, color: colors.fault }}>
        <span aria-hidden="true">{'⚠'} </span>
        {standing.length === 1 ? '1 standing alarm' : `${standing.length} standing alarms`}
      </p>
      <p style={adviceStyle}>
        Cloud alarm reports. The plant{'’'}s own trips act on their own; this screen only reads
        them.
      </p>
      <ul style={listStyle}>
        {standing.map((event) => (
          <AlarmRow key={event.id} event={event} />
        ))}
      </ul>
    </section>
  );
}

function AlarmRow({ event }: { event: AlarmEvent }) {
  const palette = CLASS_STYLE[event.alarm_class];
  const signal = signalById(event.signal_id);
  const subject =
    event.measure === 'level_percent'
      ? 'Level %'
      : (signal?.label ?? `Signal ${event.signal_id}`);

  const reading =
    event.value === null
      ? event.reason === null
        ? 'no value'
        : REASON_WORD[event.reason]
      : `${event.value.toFixed(2)} (limit ${event.limit})`;

  return (
    <li
      style={{ ...rowStyle, background: palette.surface, borderColor: palette.foreground }}
      data-testid={`alarm-${event.id}`}
    >
      <span
        style={{ ...badgeStyle, color: palette.foreground, borderColor: palette.foreground }}
      >
        {palette.word}
      </span>
      <span style={{ fontWeight: 700 }}>{subject}</span>
      <span>
        {STATE_WORD[event.state]} {'·'} {reading}
      </span>
      <span style={{ color: colors.textMuted, fontVariantNumeric: 'tabular-nums' }}>
        {new Date(event.t * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC
      </span>
      {event.acknowledged !== null && (
        <span style={{ color: colors.textMuted }}>
          Acknowledged by {event.acknowledged.role}
        </span>
      )}
    </li>
  );
}

const bannerStyle: CSSProperties = {
  padding: 12,
  background: colors.surface,
  border: '2px solid',
  borderColor: colors.border,
  borderRadius: 8,
};

const headingStyle: CSSProperties = {
  margin: 0,
  fontSize: 20,
  fontWeight: 700,
  color: colors.text,
};

const adviceStyle: CSSProperties = {
  margin: '4px 0 0',
  fontSize: 13,
  color: colors.textMuted,
};

const listStyle: CSSProperties = {
  listStyle: 'none',
  margin: '10px 0 0',
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px 12px',
  // Glove-friendly row height (S-125 criterion 4).
  minHeight: 48,
  padding: '8px 12px',
  border: '2px solid',
  borderRadius: 6,
  fontSize: 15,
  color: colors.text,
};

const badgeStyle: CSSProperties = {
  padding: '2px 8px',
  border: '2px solid',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 700,
  textTransform: 'uppercase',
};
