import Card from '@/components/Card';
import Badge from '@/components/Badge';
import { useAlarms } from '@/hooks/useAlarms';
import { useDashboardContext } from '@/layouts/DashboardLayout';
import { signalById } from '@/signals/catalog';
import { formatDateAndTime } from '@/format';

/**
 * The tank's alarm history, as the backend reports it (S-091).
 *
 * These are advisory records kept in the cloud. Acknowledging one is a note
 * for the people reading this screen and never reaches a device, so there is
 * no control here that acts on the plant.
 *
 * Acknowledging from the dashboard is its own story; this page only reads.
 */
export default function AlarmsPage(): JSX.Element {
  const { tank } = useDashboardContext();
  const { alarms, isLoading, error } = useAlarms(tank.id);

  if (isLoading) {
    return (
      <p role="status" className="text-ink p-md">
        Loading alarms…
      </p>
    );
  }

  return (
    <Card title={`Alarms & events — ${tank.name}`}>
      {error && (
        <p role="alert" className="text-ink mb-sm text-sm">
          {error}
        </p>
      )}

      {alarms.length === 0 ? (
        <p className="text-ink text-sm opacity-70">No alarms recorded for this tank.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-ink border-edge border-b text-left opacity-70">
              <th scope="col" className="py-sm">
                Time
              </th>
              <th scope="col" className="py-sm">
                Signal
              </th>
              <th scope="col" className="py-sm">
                State
              </th>
              <th scope="col" className="py-sm">
                Acknowledged
              </th>
            </tr>
          </thead>
          <tbody>
            {alarms.map((alarm) => (
              <tr key={alarm.event_id} className="border-edge border-b last:border-b-0">
                <td className="text-ink py-sm tabular-nums">
                  {formatDateAndTime(alarm.timestamp_unix_ms)}
                </td>
                <td className="text-ink py-sm">
                  {signalById(alarm.signal_id)?.label ?? alarm.signal_id}
                </td>
                <td className="py-sm">
                  <Badge state={alarm.state === 'raised' ? 'fault' : 'good'}>
                    {alarm.state === 'raised' ? 'Raised' : 'Cleared'}
                  </Badge>
                </td>
                <td className="text-ink py-sm opacity-80">
                  {alarm.acknowledged
                    ? `${alarm.acknowledged.role} — ${alarm.acknowledged.note ?? 'no note'}`
                    : 'Not acknowledged'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
