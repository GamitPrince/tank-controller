/**
 * The routes the dashboard serves.
 *
 * S-125 adds the one operator screen, `/tank/:tankId`. The tank's name, its
 * breadcrumbs and which device is on it come from the ownership endpoint
 * (S-074); until that is wired in, they are read from the query string so the
 * screen can be opened against a real backend. Resolving them from the API is
 * its own story. [Confirm]
 *
 * Login is S-124 and is not here, and the access token is deliberately not read
 * from the query string: a token in a URL ends up in history, in logs and in a
 * referrer. With no token the backend answers 401 and the screen says to sign in
 * again.
 */

import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';

import { MainTankScreen } from './screens/MainTankScreen';

export function TankRoute() {
  const { tankId } = useParams();
  const [search] = useSearchParams();

  const id = Number(tankId);
  const deviceId = search.get('device');

  if (!Number.isInteger(id) || id < 1 || deviceId === null || deviceId === '') {
    return (
      <main style={{ padding: 24 }}>
        <h1>Tank not specified</h1>
        <p>Open this screen as /tank/&lt;tank id&gt;?device=&lt;device id&gt;.</p>
      </main>
    );
  }

  return (
    <MainTankScreen
      tankId={id}
      tankName={search.get('name') ?? `Tank ${id}`}
      deviceId={deviceId}
      breadcrumbs={[
        search.get('customer') ?? 'Customer',
        search.get('plant') ?? 'Plant',
        search.get('name') ?? `Tank ${id}`,
      ]}
    />
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/tank/:tankId" element={<TankRoute />} />
      <Route path="*" element={<Navigate to="/tank/1" replace />} />
    </Routes>
  );
}
