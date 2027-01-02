import { Navigate, Route, Routes } from 'react-router-dom';
import { apiConfig } from '@/api/client';
import SessionGate from '@/auth/SessionGate';
import DashboardLayout from '@/layouts/DashboardLayout';
import OverviewPage from '@/pages/OverviewPage';
import LiveMonitoringPage from '@/pages/LiveMonitoringPage';
import AlarmsPage from '@/pages/AlarmsPage';
import PlaceholderPage from '@/pages/PlaceholderPage';
import { ThemeProvider } from '@/theme/ThemeContext';

export default function App(): JSX.Element {
  return (
    <ThemeProvider>
      <SessionGate session={apiConfig.session}>
        <Routes>
          <Route element={<DashboardLayout />}>
            <Route index element={<OverviewPage />} />
            <Route path="tanks" element={<PlaceholderPage path="/tanks" />} />
            <Route path="live" element={<LiveMonitoringPage />} />
            <Route path="history" element={<PlaceholderPage path="/history" />} />
            <Route path="alarms" element={<AlarmsPage />} />
            <Route path="devices" element={<PlaceholderPage path="/devices" />} />
            <Route path="reports" element={<PlaceholderPage path="/reports" />} />
            <Route path="users" element={<PlaceholderPage path="/users" />} />
            <Route path="settings" element={<PlaceholderPage path="/settings" />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </SessionGate>
    </ThemeProvider>
  );
}
