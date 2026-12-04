/**
 * The operator's main screen: one tank, everything Phase 1 reads from it.
 *
 * Read-only throughout. There is no control on this screen and no path from it
 * to a device: Phase 1 is sense, transmit and see, the controller is send-only,
 * and the dashboard never commands anything (AGENTS.md section 1, ADR-0004
 * decision 10). The only button is "Refresh now", which asks the backend again.
 *
 * Every value goes through `judgeReading` before it is rendered, so what the
 * operator sees is judged against the backend's clock carried forward by how
 * long this tablet has held the body. When the feed drops, the ages keep
 * climbing and the tiles turn stale on their own.
 */

import { useMemo } from 'react';
import type { CSSProperties } from 'react';

import type { LatestValue, Liveness } from '../api/types';
import { AlarmBanner } from '../components/AlarmBanner';
import { MetricTile } from '../components/MetricTile';
import { TankGraphic } from '../components/TankGraphic';
import { TankHeader } from '../components/TankHeader';
import { useAlarms } from '../hooks/useAlarms';
import { useLatestData } from '../hooks/useLatestData';
import { GROUP_TITLES, signalsInGroup } from '../signals/catalog';
import type { SignalGroup } from '../signals/catalog';
import { effectiveLiveness, judgeDevice, judgeReading } from '../signals/freshness';
import { TABLET_BREAKPOINT_PX, colors } from '../theme/colors';

/** The groups in the order the operator reads them. */
const GROUPS: readonly SignalGroup[] = ['level', 'temperature', 'alarm', 'equipment', 'health'];

const TEMPERATURE_IDS: readonly number[] = [2001, 2002, 2003, 2004, 2005, 2006];

export interface MainTankScreenProps {
  tankId: number;
  tankName: string;
  deviceId: string;
  /** Customer, plant and tank, outermost first. */
  breadcrumbs: readonly string[];
  token?: string;
  /** Set false to poll only. The tests use it to exercise the fallback. */
  useStream?: boolean;
}

/** One signal's newest reading with the age and liveness to show for it. */
interface Judged {
  value: LatestValue | null;
  ageMs: number | null;
  liveness: Liveness | null;
}

export function MainTankScreen({
  tankId,
  tankName,
  deviceId,
  breadcrumbs,
  token,
  useStream,
}: MainTankScreenProps) {
  const feed = useLatestData({ deviceId, token, useStream });
  const alarms = useAlarms({ tankId, token });

  const { latest, heldMs } = feed;

  /** Every signal's reading judged once, so a tile does no judging itself. */
  const judged = useMemo(() => {
    const byId = new Map<number, Judged>();
    if (latest === null) {
      return byId;
    }
    for (const value of latest.values) {
      const { ageMs, liveness } = judgeReading(
        latest,
        value.t,
        value.liveness,
        value.age_ms,
        heldMs,
      );
      byId.set(value.signal_id, { value, ageMs, liveness });
    }
    return byId;
  }, [latest, heldMs]);

  const device = useMemo(
    () => (latest === null ? null : judgeDevice(latest, heldMs)),
    [latest, heldMs],
  );

  const levelLiveness = useMemo(() => {
    if (
      latest === null ||
      latest.level.liveness === null ||
      latest.level.liveness === undefined
    ) {
      return null;
    }
    // The level is computed from the radar reading, so it is only as current as
    // that reading is.
    const radar = judged.get(1001);
    const ageMs = radar?.ageMs ?? 0;
    return effectiveLiveness(latest.level.liveness, ageMs);
  }, [latest, judged]);

  const temperatures = useMemo(() => {
    const values = new Map<number, LatestValue>();
    const liveness = new Map<number, Liveness>();
    for (const id of TEMPERATURE_IDS) {
      const entry = judged.get(id);
      if (entry?.value != null && entry.liveness !== null) {
        values.set(id, entry.value);
        liveness.set(id, entry.liveness);
      }
    }
    return { values, liveness };
  }, [judged]);

  return (
    <main style={pageStyle}>
      <TankHeader
        tankName={tankName}
        breadcrumbs={breadcrumbs}
        deviceId={deviceId}
        status={feed.status}
        deviceLiveness={device?.liveness ?? null}
        deviceAgeMs={device === null || !Number.isFinite(device.ageMs) ? null : device.ageMs}
        failures={feed.failures}
        error={feed.error}
        onRefresh={feed.refresh}
      />

      <AlarmBanner standing={alarms.standing} loading={alarms.loading} error={alarms.error} />

      {latest === null ? (
        <p style={emptyStyle} data-testid="no-data">
          {feed.status === 'unauthorized'
            ? 'Your session has ended. Sign in again to see this tank.'
            : feed.status === 'reconnecting'
              ? 'No data yet. Still trying to reach the backend…'
              : 'No data yet. Waiting for the first reading…'}
        </p>
      ) : (
        <div style={bodyStyle}>
          <section style={graphicPanelStyle} aria-label="Tank">
            <TankGraphic
              level={latest.level}
              levelLiveness={levelLiveness}
              temperatures={temperatures.values}
              temperatureLiveness={temperatures.liveness}
            />
          </section>

          <div style={groupsStyle}>
            {GROUPS.map((group) => (
              <section
                key={group}
                aria-label={GROUP_TITLES[group]}
                data-testid={`group-${group}`}
              >
                <h2 style={groupTitleStyle}>{GROUP_TITLES[group]}</h2>
                <div style={gridStyle}>
                  {signalsInGroup(group).map((signal) => {
                    const entry = judged.get(signal.id);
                    return (
                      <MetricTile
                        key={signal.id}
                        signal={signal}
                        value={entry?.value ?? null}
                        ageMs={entry?.ageMs ?? null}
                        liveness={entry?.liveness ?? null}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

const pageStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  padding: 16,
  minHeight: '100vh',
  background: colors.background,
  color: colors.text,
  // No blue-dominant design and a system face that is legible in sunlight
  // (S-125 criterion 4).
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
};

const bodyStyle: CSSProperties = {
  display: 'grid',
  // One column on a phone; the graphic sits beside the tiles from a tablet up.
  gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${TABLET_BREAKPOINT_PX / 2}px), 1fr))`,
  gap: 16,
  alignItems: 'start',
};

const graphicPanelStyle: CSSProperties = {
  padding: 16,
  background: colors.surface,
  border: `2px solid ${colors.border}`,
  borderRadius: 8,
};

const groupsStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const groupTitleStyle: CSSProperties = {
  margin: '0 0 8px',
  fontSize: 18,
  color: colors.textMuted,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
  gap: 10,
};

const emptyStyle: CSSProperties = {
  margin: 0,
  padding: 24,
  background: colors.surface,
  border: `2px dashed ${colors.border}`,
  borderRadius: 8,
  fontSize: 18,
  color: colors.textMuted,
};
