// The only file that knows the sign-in library, amazon-cognito-identity-js (S-204, S-207).
//
// Nothing of the library gets out of here, its errors included: their texts come
// from Cognito and may name the user.

import { CognitoAuth, CognitoAuthError, type SignInOutput } from 'amazon-cognito-identity-js';

/** Why a step did not succeed, as far as a person can do something about it. */
export type Problem =
  /** Wrong email or password, blocked, temporary password too old, too many attempts. */
  | 'refused'
  | 'wrong-code'
  | 'password-not-accepted'
  | 'too-late'
  | 'no-connection'
  /** A step or an answer that this page does not know. */
  | 'not-available';

/** The only error that leaves this file. */
export class LoginError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
    this.name = 'LoginError';
  }
}

/** What Cognito wants next. */
export type NextStep =
  | { step: 'new-password' | 'code' | 'done' }
  | { step: 'set-up-app'; secret: string; setupUri: string };

/** What a token says. Its signature is not checked here; the backend does that. */
export type Claims = Readonly<Record<string, unknown>>;

export interface AccessToken {
  text: string;
  claims: Claims;
}

/** One login, from the password to the sign-out. It is never used for a second one. */
export interface CognitoLogin {
  start(email: string, password: string): Promise<NextStep>;
  /** The answer to the last step: a new password, or a code. */
  answer(text: string): Promise<NextStep>;
  /** The token to use now, renewed when it is due or forced. Null: Cognito ended the login. */
  token(force: boolean): Promise<AccessToken | null>;
  /**
   * Gives no token from now on, and has Cognito cancel the login without waiting for it.
   * Called again, it also cancels a login that Cognito opened in the meantime.
   */
  end(): void;
}

export interface CognitoSettings {
  userPoolId: string;
  clientId: string;
  /** Replaces the network in tests. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

const APP_NAME = 'Tank-AI';
const RENEW_BEFORE_END_S = 60;
const CLIENT_ERRORS = 400;
const SERVER_ERRORS = 500;

const REFUSALS = new Set([
  'NotAuthorizedException',
  'UserNotFoundException',
  'InvalidParameterException',
  'EmptySignInPassword',
]);
const TOO_MANY_ATTEMPTS = new Set(['LimitExceededException', 'TooManyFailedAttemptsException']);
const WRONG_ANSWERS = new Set([
  'CodeMismatchException',
  'ExpiredCodeException', // a code that was used before
  'EnableSoftwareTokenMFAException', // a wrong code while setting up the app
  'InvalidPasswordException',
  'PasswordHistoryPolicyViolationException',
  'InvalidParameterException',
]);
/** UnknownError is an answer that is not Cognito's, for example from a proxy. */
const NOT_REACHED = new Set([
  'NetworkError',
  'RequestTimeoutError',
  'TooManyRequestsException',
  'UnknownError',
]);

function isNotReached({ name, statusCode = 0 }: CognitoAuthError): boolean {
  return NOT_REACHED.has(name) || statusCode >= SERVER_ERRORS;
}

function problemOf(error: unknown, step: NextStep['step'] | 'sign-in'): Problem {
  if (!(error instanceof CognitoAuthError)) return 'not-available';
  if (isNotReached(error)) return 'no-connection';
  if (TOO_MANY_ATTEMPTS.has(error.name)) return 'refused';
  if (step === 'sign-in') return REFUSALS.has(error.name) ? 'refused' : 'not-available';
  if (error.name === 'NotAuthorizedException') return 'too-late';
  if (!WRONG_ANSWERS.has(error.name)) return 'not-available';
  return step === 'new-password' ? 'password-not-accepted' : 'wrong-code';
}

/** Whether Cognito itself ended the login, and not the network or an overload. */
function isEnded(error: unknown): boolean {
  if (!(error instanceof CognitoAuthError) || isNotReached(error)) return false;
  return error.name === 'UserUnAuthenticatedException' || (error.statusCode ?? 0) >= CLIENT_ERRORS;
}

function nextStepOf({ nextStep }: SignInOutput, email: string): NextStep {
  switch (nextStep.signInStep) {
    case 'DONE':
      return { step: 'done' };
    case 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED':
      // The page has no field for anything else that Cognito might ask for here.
      if (nextStep.missingAttributes?.length) break;
      return { step: 'new-password' };
    case 'CONFIRM_SIGN_IN_WITH_TOTP_CODE':
      return { step: 'code' };
    case 'CONTINUE_SIGN_IN_WITH_TOTP_SETUP': {
      const { sharedSecret, getSetupUri } = nextStep.totpSetupDetails;
      const setupUri = getSetupUri(APP_NAME, email).toString();
      return { step: 'set-up-app', secret: sharedSecret, setupUri };
    }
  }
  throw new LoginError('not-available');
}

/** The library with nothing but this login's own memory: no browser storage, no other tab. */
function openLibrary(settings: CognitoSettings): CognitoAuth {
  const memory = new Map<string, string>();
  const storage = {
    getItem: async (key: string) => memory.get(key) ?? null,
    setItem: async (key: string, value: string) => void memory.set(key, value),
    removeItem: async (key: string) => void memory.delete(key),
  };
  const config = { ...settings, tokenRefreshThreshold: RENEW_BEFORE_END_S };
  // forRequest, because the library would otherwise note the email address and the
  // half-done login in sessionStorage, whatever storage it is given.
  return new CognitoAuth(config, storage, false).forRequest(storage);
}

export function createCognitoLogin(settings: CognitoSettings): CognitoLogin {
  let library: CognitoAuth | null = null;
  let email = '';
  let isOver = false;
  let step: NextStep['step'] | 'sign-in' = 'sign-in';

  async function advance(send: () => Promise<SignInOutput>): Promise<NextStep> {
    try {
      const next = nextStepOf(await send(), email);
      step = next.step;
      return next;
    } catch (error) {
      throw error instanceof LoginError ? error : new LoginError(problemOf(error, step));
    }
  }

  return {
    start(address, password) {
      email = address;
      return advance(async () => {
        library = openLibrary(settings);
        return library.signIn({ username: address, password });
      });
    },

    answer(text) {
      return advance(async () => {
        if (!library) throw new LoginError('not-available');
        return library.confirmSignIn({ challengeResponse: text });
      });
    },

    async token(force) {
      try {
        const session = await library?.fetchAuthSession({ forceRefresh: force });
        const token = session?.tokens?.accessToken;
        return token && !isOver ? { text: token.toString(), claims: token.payload } : null;
      } catch (error) {
        if (isEnded(error)) return null;
        throw new LoginError('no-connection');
      }
    },

    end() {
      // The library empties its memory a moment later, but before it asks Cognito. It hides
      // a failure there.
      isOver = true;
      void library?.signOut();
    },
  };
}
