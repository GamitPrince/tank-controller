// A user pool that exists only in a test (S-207): the real library talks to it in
// place of the network. It knows the order of the steps, the sessions between them
// and the changing refresh tokens. It does not check the password's proof, so a
// wrong password is a planned refusal. Its tokens are signed by nobody.

import { vi } from 'vitest';

type Body = Record<string, unknown>;

export const EMAIL = 'person@example.test';
export const PASSWORD = 'Temporary-Pass-1';
export const POOL = { userPoolId: 'xx-test-1_FakePool', clientId: 'fake-client' };
export const CODE = '123456';
export const SECRET = 'FAKESECRETKEY234';
export const TOKEN_LIFETIME_S = 3_600;
const STEP_TIME_MS = 15 * 60_000; // as in cognito.tf
const MS_PER_S = 1_000;

/** Moves the clock only; the library's waits between its tries stay real. */
export function passSeconds(seconds: number): void {
  vi.setSystemTime(Date.now() + seconds * MS_PER_S);
}

function base64Url(content: unknown): string {
  return btoa(JSON.stringify(content)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

class Refusal extends Error {
  constructor(
    readonly type: string,
    readonly status = 400,
  ) {
    super(`${type} for ${EMAIL}`);
  }
}

export class FakeCognito {
  /** Steps after the password, in this order. */
  steps: string[] = [];
  claims: Body = {
    'cognito:groups': ['operator'],
    'custom:customer_id': '7',
    'custom:access_limit': 'all',
  };
  /** More parameters of a step, for example what else the new password needs. */
  parameters: Record<string, string> = {};
  offline = false;
  refreshToken = '';
  readonly requests: { operation: string; body: Body }[] = [];
  readonly revoked: unknown[] = [];
  private planned: { operation: string; refusal: Refusal }[] = [];
  private session = { id: '', endsAt: 0 };
  private count = 0;
  private gate: Promise<void> = Promise.resolve();

  /** Refuses the next request of this kind, as Cognito words it. */
  refuseNext(operation: string, type: string, status?: number): void {
    this.planned.push({ operation, refusal: new Refusal(type, status) });
  }

  /** Holds all answers back until the returned function is called. */
  hold(): () => void {
    let release = (): void => undefined;
    this.gate = new Promise((resolve) => (release = resolve));
    return release;
  }

  sent(operation: string): Body[] {
    return this.requests.filter((request) => request.operation === operation).map((r) => r.body);
  }

  readonly fetch = async (_url: string, init: RequestInit): Promise<Response> => {
    const operation = new Headers(init.headers).get('X-Amz-Target')?.split('.')[1] ?? '';
    const body = JSON.parse(String(init.body)) as Body;
    this.requests.push({ operation, body });
    if (this.offline) throw new TypeError('Failed to fetch');
    await this.gate;
    try {
      return Response.json(this.answer(operation, body));
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return Response.json({ __type: error.type, message: error.message }, { status: error.status });
    }
  };

  private answer(operation: string, body: Body): Body {
    const index = this.planned.findIndex((plan) => plan.operation === operation);
    if (index >= 0) throw this.planned.splice(index, 1)[0].refusal;
    switch (operation) {
      case 'InitiateAuth':
        // The app client allows nothing else (S-206).
        if (body.AuthFlow !== 'USER_SRP_AUTH') throw new Refusal('InvalidParameterException');
        return this.challenge('PASSWORD_VERIFIER', {
          SRP_B: 'abcdef',
          SALT: '1234',
          SECRET_BLOCK: btoa('block'),
          USER_ID_FOR_SRP: 'user-1',
        });
      case 'RespondToAuthChallenge':
        this.checkSession(body);
        return this.respond(body);
      case 'AssociateSoftwareToken':
        this.checkSession(body);
        return { SecretCode: SECRET, Session: this.newSession() };
      case 'VerifySoftwareToken':
        this.checkSession(body);
        if (body.UserCode !== CODE) throw new Refusal('EnableSoftwareTokenMFAException');
        return { Status: 'SUCCESS', Session: this.newSession() };
      case 'GetTokensFromRefreshToken':
        if (body.RefreshToken !== this.refreshToken) throw new Refusal('RefreshTokenReuseException');
        return this.tokens();
      case 'RevokeToken':
        this.revoked.push(body.Token);
        return {};
    }
    throw new Refusal('InvalidAction');
  }

  private respond({ ChallengeName, ChallengeResponses }: Body): Body {
    const given = ChallengeResponses as Record<string, string>;
    if (ChallengeName === 'SOFTWARE_TOKEN_MFA' && given.SOFTWARE_TOKEN_MFA_CODE !== CODE) {
      throw new Refusal('CodeMismatchException');
    }
    const next = this.steps.shift();
    if (!next) return this.tokens();
    return this.challenge(next, {
      ...(next === 'MFA_SETUP' ? { MFAS_CAN_SETUP: '["SOFTWARE_TOKEN_MFA"]' } : {}),
      ...this.parameters,
    });
  }

  private challenge(name: string, parameters: Record<string, string>): Body {
    return { ChallengeName: name, ChallengeParameters: parameters, Session: this.newSession() };
  }

  private newSession(): string {
    this.session = { id: `session-${(this.count += 1)}`, endsAt: Date.now() + STEP_TIME_MS };
    return this.session.id;
  }

  private checkSession(body: Body): void {
    if (body.Session !== this.session.id || Date.now() > this.session.endsAt) {
      throw new Refusal('NotAuthorizedException');
    }
  }

  private tokens(): Body {
    const iat = Math.floor(Date.now() / MS_PER_S);
    const times = { iat, exp: iat + TOKEN_LIFETIME_S, jti: `token-${(this.count += 1)}` };
    const token = (claims: Body): string =>
      [{ alg: 'none' }, { sub: 'user-1', origin_jti: 'login-1', ...times, ...claims }, 'nobody']
        .map(base64Url)
        .join('.');
    this.refreshToken = `refresh-${this.count}`;
    return {
      AuthenticationResult: {
        AccessToken: token({ token_use: 'access', ...this.claims }),
        IdToken: token({ token_use: 'id', email: EMAIL }),
        RefreshToken: this.refreshToken,
      },
    };
  }
}
