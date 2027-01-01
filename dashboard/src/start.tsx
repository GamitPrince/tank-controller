import { StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import Card from '@/components/Card';
import { ConfigError, loadRuntimeConfig, setRuntimeConfig } from '@/api/runtimeConfig';

const NOT_SET_UP = 'The dashboard is not set up. Tell your administrator.';
const NOT_LOADED = 'The dashboard could not be loaded. Check the network and reload the page.';

/** Shown instead of the dashboard, so that no made-up value takes its place. */
function StartProblem({ error }: { error: unknown }): JSX.Element {
  const isSetup = error instanceof ConfigError;
  return (
    <div className="surface-page flex min-h-screen items-center justify-center p-md">
      <Card title="Tank-AI">
        <p role="alert" className="text-value">
          {isSetup ? NOT_SET_UP : NOT_LOADED}
        </p>
        {isSetup && <p className="text-muted mt-sm text-sm">{error.message}</p>}
      </Card>
    </div>
  );
}

/**
 * Starts the dashboard. The settings come first and the app is loaded after them,
 * because its modules read them as soon as they are loaded.
 */
export async function start(
  root: Pick<Root, 'render'>,
  mode: string | undefined,
  loadApp: () => Promise<{ default: () => JSX.Element }> = () => import('./App'),
): Promise<void> {
  try {
    if (mode?.trim() === 'login') setRuntimeConfig(await loadRuntimeConfig());
    const { default: App } = await loadApp();
    root.render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    );
  } catch (error) {
    console.error(error);
    root.render(<StartProblem error={error} />);
  }
}
