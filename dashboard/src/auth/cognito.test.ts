import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import { createCognitoLogin, LoginError, type CognitoLogin, type NextStep } from './cognito';

const WRONG_CODE = '000000';
const NEW_PASSWORD = 'My-Own-Password-2';

let cognito: FakeCognito;
let login: CognitoLogin;

expectNoLeaks();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  cognito = new FakeCognito();
  login = createCognitoLogin({ ...POOL, fetch: cognito.fetch });
});

function start(...steps: string[]): Promise<NextStep> {
  cognito.steps = steps;
  return login.start(EMAIL, PASSWORD);
}

/** The problem of a step that fails. Its error says nothing else. */
async function problemOf(step: Promise<NextStep>): Promise<string> {
  const error = await step.then(
    () => expect.fail('the step succeeded'),
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(LoginError);
  const { problem, message } = error as LoginError;
  expect(message).toBe(problem);
  return problem;
}

describe('the steps of a sign-in', () => {
  it('sends a proof instead of the password', async () => {
    expect(await start()).toEqual({ step: 'done' });
    expect(cognito.requests.map((request) => request.operation)).toEqual([
      'InitiateAuth',
      'RespondToAuthChallenge',
    ]);
    expect(JSON.stringify(cognito.requests)).not.toContain(PASSWORD);
  });

  it('takes a new user through password, app and code in one go', async () => {
    expect(await start('NEW_PASSWORD_REQUIRED', 'MFA_SETUP')).toEqual({ step: 'new-password' });

    const setUp = await login.answer(NEW_PASSWORD);
    expect(setUp).toMatchObject({ step: 'set-up-app', secret: SECRET });
    const { setupUri } = setUp as { setupUri: string };
    expect(setupUri).toContain(`secret=${SECRET}`);
    expect(decodeURIComponent(setupUri)).toContain(`Tank-AI:${EMAIL}`);

    passSeconds(14 * 60);
    expect(await problemOf(login.answer(WRONG_CODE))).toBe('wrong-code');
    expect(await login.answer(CODE)).toEqual({ step: 'done' });
  });

  it('asks for the code, and takes another after a wrong or a used one', async () => {
    expect(await start('SOFTWARE_TOKEN_MFA')).toEqual({ step: 'code' });
    expect(await problemOf(login.answer(WRONG_CODE))).toBe('wrong-code');
    cognito.refuseNext('RespondToAuthChallenge', 'ExpiredCodeException');
    expect(await problemOf(login.answer(CODE))).toBe('wrong-code');
    expect(await login.answer(CODE)).toEqual({ step: 'done' });
  });

  it('says when Cognito does not accept the new password', async () => {
    await start('NEW_PASSWORD_REQUIRED');
    cognito.refuseNext('RespondToAuthChallenge', 'InvalidPasswordException');
    expect(await problemOf(login.answer('short'))).toBe('password-not-accepted');
  });

  it.each([
    ['InitiateAuth', 'UserNotFoundException', 'refused'],
    ['RespondToAuthChallenge', 'NotAuthorizedException', 'refused'],
    ['RespondToAuthChallenge', 'TooManyFailedAttemptsException', 'refused'],
    ['RespondToAuthChallenge', 'PasswordResetRequiredException', 'not-available'],
    ['InitiateAuth', 'ResourceNotFoundException', 'not-available'],
  ])('%s refused with %s: %s', async (operation, type, problem) => {
    cognito.refuseNext(operation, type);
    expect(await problemOf(start())).toBe(problem);
  });

  it.each(['SMS_MFA', 'EMAIL_OTP', 'SELECT_MFA_TYPE', 'CUSTOM_CHALLENGE', 'SOMETHING_NEW'])(
    'is not available when Cognito wants %s',
    async (step) => {
      expect(await problemOf(start(step))).toBe('not-available');
    },
  );

  it('is not available when Cognito wants more with the new password', async () => {
    cognito.parameters = { requiredAttributes: '["userAttributes.phone_number"]' };
    expect(await problemOf(start('NEW_PASSWORD_REQUIRED'))).toBe('not-available');
  });

  it('is not available with a pool number that is none', async () => {
    login = createCognitoLogin({ ...POOL, userPoolId: 'nonsense', fetch: cognito.fetch });
    expect(await problemOf(start())).toBe('not-available');
  });

  it('is too late after 15 minutes', async () => {
    await start('SOFTWARE_TOKEN_MFA');
    passSeconds(16 * 60);
    expect(await problemOf(login.answer(CODE))).toBe('too-late');
  });

  it('can repeat a step after the network was away', async () => {
    await start('SOFTWARE_TOKEN_MFA');
    cognito.offline = true;
    expect(await problemOf(login.answer(CODE))).toBe('no-connection');
    cognito.offline = false;
    expect(await login.answer(CODE)).toEqual({ step: 'done' });
  });
});

describe('the token', () => {
  const now = async (force = false): Promise<string | undefined> => (await login.token(force))?.text;
  const renewals = (): unknown[] =>
    cognito.sent('GetTokensFromRefreshToken').map((body) => body.RefreshToken);

  it('comes with its claims, and not before the sign-in', async () => {
    expect(await login.token(false)).toBeNull();
    await start();
    expect((await login.token(false))?.claims).toMatchObject(cognito.claims);
  });

  it('is renewed 60 seconds before it ends, each time with the newest refresh token', async () => {
    await start();
    const first = await now();
    passSeconds(TOKEN_LIFETIME_S - 61);
    expect(await now()).toBe(first);

    const newest = [cognito.refreshToken];
    passSeconds(2);
    const second = await now();
    expect(second).not.toBe(first);
    newest.push(cognito.refreshToken);
    passSeconds(TOKEN_LIFETIME_S);
    expect(await now()).not.toBe(second);
    expect(renewals()).toEqual(newest);
    expect(new Set(newest).size).toBe(2);
  });

  it.each([false, true])('is renewed once for three requests at once (forced: %s)', async (force) => {
    await start();
    passSeconds(TOKEN_LIFETIME_S);
    const tokens = await Promise.all([now(force), now(force), now(force)]);
    expect(new Set(tokens).size).toBe(1);
    expect(renewals()).toHaveLength(1);
  });

  it.each(['NotAuthorizedException', 'RefreshTokenReuseException', 'UserNotFoundException'])(
    'is gone when Cognito refuses the renewal with %s',
    async (type) => {
      await start();
      cognito.refuseNext('GetTokensFromRefreshToken', type);
      expect(await login.token(true)).toBeNull();
    },
  );

  it('is used to its end without a network, and renewed when that is back', async () => {
    await start();
    const token = await now();
    cognito.offline = true;
    passSeconds(TOKEN_LIFETIME_S - 30);
    expect(await now()).toBe(token);
    passSeconds(60);
    await expect(login.token(false)).rejects.toEqual(new LoginError('no-connection'));
    cognito.offline = false;
    expect(await now()).not.toBe(token);
  });

  it('is not gone when something between us and Cognito refuses', async () => {
    await start();
    cognito.refuseNext('GetTokensFromRefreshToken', '', 403);
    await expect(login.token(true)).rejects.toEqual(new LoginError('no-connection'));
  });

  it.each([false, true])('is gone at once after the end (offline: %s)', async (offline) => {
    await start();
    const { refreshToken } = cognito;
    cognito.hold();
    cognito.offline = offline;
    login.end();
    expect(await login.token(false)).toBeNull();
    await vi.waitFor(() => expect(cognito.sent('RevokeToken')[0]?.Token).toBe(refreshToken));
  });
});
