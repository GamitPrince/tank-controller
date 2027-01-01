import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpClient } from '@/api/http';
import {
  CODE,
  EMAIL,
  FakeCognito,
  PASSWORD,
  passSeconds,
  POOL,
  SECRET,
  TOKEN_LIFETIME_S,
} from '@/test/fakeCognito';
import { expectNoLeaks } from '@/test/noLeaks';
import { createCognitoLogin } from './cognito';
import { Session } from './session';

const OPERATOR = { step: 'signed-in', access: { role: 'operator', customerId: '7' } };
const at = (step: string, notice: string | null = null): object => ({ step, busy: false, notice });
const renewals = (): number => cognito.sent('GetTokensFromRefreshToken').length;

let cognito: FakeCognito;
let session: Session;

expectNoLeaks();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  cognito = new FakeCognito();
  session = new Session(() => createCognitoLogin({ ...POOL, fetch: cognito.fetch }));
});

async function signIn(...steps: string[]): Promise<void> {
  cognito.steps = steps;
  await session.signIn(` ${EMAIL} `, PASSWORD);
}

describe('signing in', () => {
  it('shows each step, its problem, and the secret only during the setup', async () => {
    expect(session.state()).toEqual(at('sign-in'));
    await signIn('NEW_PASSWORD_REQUIRED', 'MFA_SETUP');
    expect(session.state()).toEqual(at('new-password'));
    await session.answer('My-Own-Password-2');
    const setUp = session.state();
    expect(setUp).toMatchObject({ ...at('set-up-app'), secret: SECRET });
    await session.answer('000000');
    expect(session.state()).toEqual({ ...setUp, notice: 'wrong-code' });
    await session.answer(CODE);
    expect(session.state()).toEqual(OPERATOR);
    expect(cognito.sent('InitiateAuth')[0].AuthParameters).toMatchObject({ USERNAME: EMAIL });
  });

  it('keeps the step without a network', async () => {
    await signIn('SOFTWARE_TOKEN_MFA');
    cognito.offline = true;
    await session.answer(CODE);
    expect(session.state()).toEqual(at('code', 'no-connection'));
  });

  it('starts again after a refusal, and when a step took too long', async () => {
    cognito.refuseNext('RespondToAuthChallenge', 'NotAuthorizedException');
    await signIn();
    expect(session.state()).toEqual(at('sign-in', 'refused'));
    await signIn('SOFTWARE_TOKEN_MFA');
    passSeconds(16 * 60);
    await session.answer(CODE);
    expect(session.state()).toEqual(at('sign-in', 'too-late'));
  });

  it('sends nothing twice while a request runs', async () => {
    const release = cognito.hold();
    const first = signIn();
    expect(session.state()).toEqual({ step: 'sign-in', busy: true, notice: null });
    await signIn();
    release();
    await first;
    expect(cognito.sent('InitiateAuth')).toHaveLength(1);
  });

  it('cancels a login that arrives after the sign-in was given up', async () => {
    await signIn('SOFTWARE_TOKEN_MFA');
    const release = cognito.hold();
    const late = session.answer(CODE);
    session.signOut();
    release();
    await late;
    expect(session.state()).toEqual(at('sign-in'));
    await vi.waitFor(() => expect(cognito.revoked).toEqual([cognito.refreshToken]));
  });

  it('shows an account without a role as signed in without access', async () => {
    cognito.claims = {};
    await signIn();
    expect(session.state()).toEqual({ step: 'signed-in', access: null });
  });
});

describe('while signed in', () => {
  it('follows a role that changed with the token, and tells its listeners once', async () => {
    await signIn();
    const changed = vi.fn();
    const stop = session.subscribe(changed);
    cognito.claims = { 'cognito:groups': ['admin'], 'custom:customer_id': '7' };
    passSeconds(TOKEN_LIFETIME_S);
    await session.tokens.current();
    await session.tokens.current();
    expect(session.state()).toMatchObject({ access: { role: 'admin' } });
    expect(changed).toHaveBeenCalledOnce();
    stop();
    session.signOut();
    expect(changed).toHaveBeenCalledOnce();
  });

  it('ends when Cognito refuses the renewal', async () => {
    await signIn();
    passSeconds(TOKEN_LIFETIME_S);
    cognito.refuseNext('GetTokensFromRefreshToken', 'NotAuthorizedException');
    await expect(session.tokens.current()).rejects.toMatchObject({ kind: 'unauthenticated' });
    expect(session.state()).toEqual(at('sign-in', 'ended'));
  });

  it('does not end without a network', async () => {
    await signIn();
    cognito.offline = true;
    passSeconds(TOKEN_LIFETIME_S);
    await expect(session.tokens.current()).rejects.toMatchObject({ kind: 'network' });
    expect(session.state()).toEqual(OPERATOR);
  });
});

describe('with the backend', () => {
  /** Asks a backend that accepts only some tokens. */
  function askBackend(accepts: (token: string) => boolean): Promise<unknown> {
    const fetch = async (_url: string, init: RequestInit): Promise<Response> => {
      const token = new Headers(init.headers).get('Authorization')?.split(' ')[1] ?? '';
      return Response.json({ events: [], more: false }, { status: accepts(token) ? 200 : 401 });
    };
    return createHttpClient({ baseUrl: '', tokens: session.tokens, fetch }).getAlarms('1');
  }

  it('renews a refused token once, also for an answer that comes after the renewal', async () => {
    await signIn();
    const refused = await session.tokens.current();
    const accepts = (token: string): boolean => token !== refused;
    await Promise.all([1, 2, 3].map(() => askBackend(accepts)));
    expect(renewals()).toBe(1);
    expect(await session.tokens.renew(refused)).toBe(await session.tokens.current());
    expect(renewals()).toBe(1);
    expect(session.state()).toEqual(OPERATOR);
  });

  it('ends the login when the new token is refused too', async () => {
    await signIn();
    await expect(askBackend(() => false)).rejects.toMatchObject({ kind: 'unauthenticated' });
    expect(session.state()).toEqual(at('sign-in', 'not-accepted'));
  });

  it('does not let an old token end or use the login of the next person', async () => {
    await signIn();
    const old = await session.tokens.current();
    session.signOut();
    await signIn();
    expect(await session.tokens.renew(old)).toBeNull();
    session.tokens.ended(old);
    expect(session.state()).toEqual(OPERATOR);
  });
});

describe('signing out', () => {
  it.each([false, true])('clears before Cognito answers (offline: %s)', async (offline) => {
    await signIn();
    const { refreshToken } = cognito;
    cognito.hold();
    cognito.offline = offline;
    session.signOut();
    expect(session.state()).toEqual(at('sign-in'));
    await expect(session.tokens.current()).rejects.toMatchObject({ kind: 'unauthenticated' });
    await vi.waitFor(() => expect(cognito.sent('RevokeToken')[0]?.Token).toBe(refreshToken));
  });

  it('is not undone by a renewal that arrives late', async () => {
    await signIn();
    passSeconds(TOKEN_LIFETIME_S);
    const release = cognito.hold();
    const late = session.tokens.current();
    await vi.waitFor(() => expect(renewals()).toBe(1));
    session.signOut();
    release();
    await expect(late).rejects.toMatchObject({ kind: 'unauthenticated' });
    expect(session.state()).toEqual(at('sign-in'));
  });
});
