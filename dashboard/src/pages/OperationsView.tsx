import { useMemo } from 'react';
import TankPanel from '@/components/TankPanel';
import { useDashboardContext } from '@/layouts/DashboardLayout';

export default function OperationsView(): JSX.Element {
  const { plant } = useDashboardContext();

  const tanks = useMemo(() => plant.tanks, [plant]);

  if (!tanks || tanks.length === 0) {
    return (
      <div className="flex items-center justify-center p-md">
        <p className="text-ink opacity-70">No tanks available for this plant.</p>
      </div>
    );
  }

  return (
    <div className="space-y-md">
      <h1 className="text-ink text-2xl font-bold">Operations</h1>
      <div className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {tanks.map((tank) => (
          <TankPanel key={tank.id} tank={tank} />
        ))}
      </div>
    </div>
  );
}
