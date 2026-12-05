import Card from './Card';
import Badge from './Badge';
import type { RecentEvent, RecentEventKind } from '@/types/index';
import type { SignalState } from '@/theme/colors';
import { formatTimeOfDay } from '@/format';

interface RecentEventsPanelProps {
  events: RecentEvent[];
}

const KIND_STATE: Record<RecentEventKind, SignalState> = {
  reading: 'good',
  alarm_raised: 'fault',
  alarm_cleared: 'good',
};

const KIND_WORD: Record<RecentEventKind, string> = {
  reading: 'Reading',
  alarm_raised: 'Raised',
  alarm_cleared: 'Cleared',
};

/** What has happened lately, newest first. */
export default function RecentEventsPanel({ events }: RecentEventsPanelProps): JSX.Element {
  const newestFirst = [...events].sort((a, b) => b.timestampUnixMs - a.timestampUnixMs);

  return (
    <Card title="Recent events">
      {newestFirst.length === 0 ? (
        <p className="text-ink text-sm opacity-70">No events recorded.</p>
      ) : (
        <ul className="max-h-64 space-y-sm overflow-y-auto">
          {newestFirst.map((event) => (
            <li
              key={event.id}
              className="border-edge flex items-center gap-md border-b pb-sm last:border-b-0"
            >
              <time
                dateTime={new Date(event.timestampUnixMs).toISOString()}
                className="text-ink w-20 flex-shrink-0 text-xs tabular-nums opacity-70"
              >
                {formatTimeOfDay(event.timestampUnixMs)}
              </time>
              <Badge state={KIND_STATE[event.kind]}>{KIND_WORD[event.kind]}</Badge>
              <span className="text-ink flex-1 text-sm">
                <span className="font-medium">{event.signalLabel}</span>
                <span className="opacity-80"> — {event.message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
