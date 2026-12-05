import Card from '@/components/Card';
import { useDashboardContext } from '@/layouts/DashboardLayout';

/**
 * Placeholder. The detailed live view is its own story (P1-22); this page
 * exists so the navigation is complete and says plainly that it is not built,
 * rather than showing an empty screen that reads as a fault.
 */
export default function LiveMonitoringPage(): JSX.Element {
  const { tank } = useDashboardContext();

  return (
    <Card title="Live monitoring">
      <p className="text-ink text-sm">
        The detailed live view for {tank.name} is not built yet. The headline readings for this
        tank are on the Overview page.
      </p>
    </Card>
  );
}
