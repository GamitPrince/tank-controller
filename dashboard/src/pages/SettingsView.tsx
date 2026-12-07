import { useMemo } from 'react';
import { useDashboardContext } from '@/layouts/DashboardLayout';

export default function SettingsView(): JSX.Element {
  const { plant } = useDashboardContext();

  const tanks = useMemo(() => plant.tanks, [plant]);

  return (
    <div className="space-y-md">
      <h1 className="text-ink text-2xl font-bold">Settings</h1>

      <div className="surface-panel rounded-lg p-md">
        <p className="text-ink text-sm opacity-70">
          Phase 1: Tank settings are read-only. Advanced configurations are coming in Phase 2.
        </p>
      </div>

      <div className="surface-panel rounded-lg p-md">
        <h2 className="text-ink mb-md text-lg font-semibold">Tanks</h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-edge border-b">
              <th className="text-ink px-md py-sm text-left font-semibold opacity-70">Tank Name</th>
              <th className="text-ink px-md py-sm text-left font-semibold opacity-70">Device ID</th>
            </tr>
          </thead>
          <tbody>
            {tanks.map((tank) => (
              <tr key={tank.id} className="border-edge border-b">
                <td className="text-ink px-md py-sm">{tank.name}</td>
                <td className="text-ink px-md py-sm font-mono text-xs opacity-70">
                  {tank.deviceId}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
