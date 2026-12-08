import { Link } from 'react-router-dom';
import Card from './Card';
import Badge from './Badge';
import type { RecentEvent, RecentEventKind } from '@/types/index';
import type { SignalState } from '@/theme/colors';
import { formatDateAndTime } from '@/format';

interface RecentEventsPanelProps {
  events: RecentEvent[];
}

/** How serious the entry is. A reading is informational, not a condition. */
const KIND_SEVERITY: Record<RecentEventKind, { state: SignalState; word: string }> = {
  reading: { state: 'unknown', word: 'Info' },
  alarm_raised: { state: 'fault', word: 'Alarm' },
  alarm_cleared: { state: 'good', word: 'Cleared' },
  alarm_unknown: { state: 'unknown', word: 'Cannot evaluate' },
};

/** Where the entry stands now, which is not the same as how serious it is. */
const KIND_STATUS: Record<RecentEventKind, { state: SignalState; word: string }> = {
  reading: { state: 'good', word: 'Resolved' },
  alarm_raised: { state: 'fault', word: 'Standing' },
  alarm_cleared: { state: 'good', word: 'Resolved' },
  alarm_unknown: { state: 'unknown', word: 'Standing' },
};

const COLUMNS = ['Time', 'Severity', 'Source', 'Event', 'Status'] as const;

export default function RecentEventsPanel({ events }: RecentEventsPanelProps): JSX.Element {
  return (
    <Card
      title="Recent Events"
      action={
        <Link to="/alarms" className="text-accent touch-target flex items-center text-sm">
          View All Events
        </Link>
      }
    >
      {events.length === 0 ? (
        <p className="text-muted text-sm">Nothing recorded yet.</p>
      ) : (
        /* The list scrolls inside its own panel, so a long one does not
           push the rest of the screen off the window. */
        <div className="max-h-[112px] overflow-auto">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr className="border-edge border-b">
                {COLUMNS.map((column) => (
                  <th
                    key={column}
                    scope="col"
                    className="text-muted whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-normal"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((event) => {
                const severity = KIND_SEVERITY[event.kind];
                const status = KIND_STATUS[event.kind];

                return (
                  <tr key={event.id} className="border-edge border-b last:border-b-0">
                    <td className="text-ink whitespace-nowrap px-2 py-1.5 tabular-nums">
                      {formatDateAndTime(event.timestampUnixMs)}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge state={severity.state}>{severity.word}</Badge>
                    </td>
                    <td className="text-value whitespace-nowrap px-2 py-1.5">
                      {event.signalLabel}
                    </td>
                    <td className="text-ink px-2 py-1.5">{event.message}</td>
                    <td className="px-2 py-1.5">
                      <Badge state={status.state}>{status.word}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
