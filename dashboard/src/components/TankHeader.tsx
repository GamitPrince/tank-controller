/**
 * The strip across the top: which tank, how the feed is doing, how old the data is.
 *
 * The connection state and the device's own liveness are separate things and
 * are shown separately. A stream can be open while the device has stopped
 * sending, and the device can be fine while this tablet has lost the backend.
 * Showing one in place of the other would let the operator read "connected" as
 * "the readings are current", which is the failure this screen exists to avoid.
 */

import type { CSSProperties } from 'react';

import type { Liveness } from '../api/types';
import type { ConnectionStatus } from '../hooks/useLatestData';
import { formatAge, livenessText } from '../signals/present';
import { TOUCH_TARGET_PX, colors } from '../theme/colors';

/** What each connection state is called and what colour it wears. */
const CONNECTION: Record<ConnectionStatus, { text: string; colour: string }> = {
  connecting: { text: 'Connecting…', colour: colors.warning },
  streaming: { text: 'Live stream', colour: colors.good },
  polling: { text: 'Polling', colour: colors.good },
  reconnecting: { text: 'Reconnecting…', colour: colors.fault },
  unauthorized: { text: 'Sign in again', colour: colors.fault },
};

export interface TankHeaderProps {
  tankName: string;
  /** Customer, plant and tank, outermost first. */
  breadcrumbs: readonly string[];
  deviceId: string;
  status: ConnectionStatus;
  /** The device's liveness, already judged, or null before the first body. */
  deviceLiveness: Liveness | null;
  /** How old the device's newest scan is, already judged. */
  deviceAgeMs: number | null;
  /** Consecutive failed attempts, shown while reconnecting. */
  failures: number;
  error: string | null;
  onRefresh: () => void;
}

export function TankHeader({
  tankName,
  breadcrumbs,
  deviceId,
  status,
  deviceLiveness,
  deviceAgeMs,
  failures,
  error,
  onRefresh,
}: TankHeaderProps) {
  const connection = CONNECTION[status];
  const current = deviceLiveness === 'live';

  return (
    <header style={headerStyle} data-testid="tank-header">
      <div>
        <nav aria-label="Location" style={breadcrumbStyle}>
          {breadcrumbs.join(' › ')}
        </nav>
        <h1 style={titleStyle}>{tankName}</h1>
        <p style={deviceStyle}>Device {deviceId}</p>
      </div>

      <div style={statusColumnStyle}>
        <p
          style={{ ...statusLineStyle, color: connection.colour }}
          data-testid="connection-status"
        >
          <span aria-hidden="true">{'●'} </span>
          {connection.text}
          {status === 'reconnecting' && failures > 0 && ` (${failures} failed)`}
        </p>

        <p
          style={{ ...statusLineStyle, color: current ? colors.good : colors.stale }}
          data-testid="device-liveness"
        >
          {deviceLiveness === null
            ? 'Waiting for the first reading'
            : `Device data: ${livenessText(deviceLiveness)}`}
          {deviceAgeMs !== null && deviceLiveness !== null && ` · ${formatAge(deviceAgeMs)}`}
        </p>

        {error !== null && (
          <p style={errorStyle} role="status" data-testid="feed-error">
            {error}
          </p>
        )}

        <button type="button" onClick={onRefresh} style={refreshStyle}>
          Refresh now
        </button>
      </div>
    </header>
  );
}

const headerStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  alignItems: 'flex-start',
  gap: 16,
  padding: 16,
  background: colors.surface,
  border: `2px solid ${colors.border}`,
  borderRadius: 8,
};

const breadcrumbStyle: CSSProperties = {
  fontSize: 14,
  color: colors.textMuted,
};

const titleStyle: CSSProperties = {
  margin: '4px 0 0',
  fontSize: 28,
  color: colors.text,
};

const deviceStyle: CSSProperties = {
  margin: '4px 0 0',
  fontSize: 14,
  color: colors.textMuted,
  fontVariantNumeric: 'tabular-nums',
};

const statusColumnStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 6,
};

const statusLineStyle: CSSProperties = {
  margin: 0,
  fontSize: 16,
  fontWeight: 600,
};

const errorStyle: CSSProperties = {
  margin: 0,
  fontSize: 13,
  color: colors.fault,
  maxWidth: 320,
};

const refreshStyle: CSSProperties = {
  // Glove-friendly (S-125 criterion 4).
  minWidth: TOUCH_TARGET_PX * 2,
  minHeight: TOUCH_TARGET_PX,
  padding: '0 16px',
  fontSize: 16,
  fontWeight: 600,
  color: colors.text,
  background: colors.surfaceSunken,
  border: `2px solid ${colors.borderStrong}`,
  borderRadius: 8,
  cursor: 'pointer',
};
