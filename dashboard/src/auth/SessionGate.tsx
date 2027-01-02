import { useSyncExternalStore } from 'react';
import LoginPage from '@/pages/LoginPage';
import type { Session } from './session';

interface SessionGateProps {
  /** Null in the modes without a login, which show the pages at once. */
  session: Session | null;
  children: React.ReactNode;
}

/**
 * Stands around all pages (S-204). Without a login the pages are not hidden but
 * removed, with every value they held, and an answer that arrives later finds
 * nobody. The address stays, so the same page opens after signing in.
 */
export default function SessionGate({ session, children }: SessionGateProps): JSX.Element {
  return session ? <Gate session={session}>{children}</Gate> : <>{children}</>;
}

function Gate({ session, children }: { session: Session; children: React.ReactNode }): JSX.Element {
  const state = useSyncExternalStore(session.subscribe, session.state);
  if (state.step === 'signed-in') return <>{children}</>;
  return <LoginPage session={session} state={state} />;
}
