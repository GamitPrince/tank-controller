import { Navigate, Route, Routes } from 'react-router-dom';
import DashboardLayout from '@/layouts/DashboardLayout';
import OverviewPage from '@/pages/OverviewPage';
import OperationsView from '@/pages/OperationsView';
import SettingsView from '@/pages/SettingsView';
import LiveMonitoringPage from '@/pages/LiveMonitoringPage';
import AlarmsPage from '@/pages/AlarmsPage';
import LoginPage from '@/pages/LoginPage';
import { ThemeProvider } from '@/theme/ThemeContext';

/**
 * The router is mounted by the caller, so a test can render the app at any
 * route with a MemoryRouter instead of having to drive the address bar.
 */
export default function App(): JSX.Element {
  return (
    <ThemeProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<DashboardLayout />}>
          <Route index element={<Navigate to="/operations" replace />} />
          <Route path="operations" element={<OperationsView />} />
          <Route path="settings" element={<SettingsView />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="live-monitoring" element={<LiveMonitoringPage />} />
          <Route path="alarms" element={<AlarmsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/operations" replace />} />
      </Routes>
    </ThemeProvider>
  );
}
