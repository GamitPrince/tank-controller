// Who is signed in, and how far a sign-in has come (S-210, step 2 of S-204).
//
// One state for the screens to draw, and the token source that http.ts asks. The
// tokens are in memory only, so a reload asks for password and code again. Each
// login gets a CognitoLogin of its own, which is dropped with everything in it
// when the login ends: an answer that arrives later finds nobody.

import { ApiError } from '@/api/errors';
import type { TokenSource } from '@/api/tokens';
import { accessFrom, type Access } from './claims';
import { LoginError, type CognitoLogin, type NextStep, type Problem } from './cognito';

/** Why a login is over: Cognito ended it, or the backend refused even a new token. */
export type Ending = 'ended' | 'not-accepted';

interface OpenStep {
  /** A request is running, so nothing may be sent. */
  busy: boolean;
  /** What went wrong last. The texts are in S-204. */
  notice: Problem | Ending | null;
}

export type SessionState =
  | (OpenStep & { step: 'sign-in' | 'new-password' | 'code' })
  | (OpenStep & { step: 'set-up-app'; secret: string; setupUri: string })
  /** Without access the account has no role, no customer or two roles. */
  | { step: 'signed-in'; access: Access | null };

const READY = { busy: false, notice: null };
/** After these Cognito does not go on with the same sign-in. */
const START_AGAIN: ReadonlySet<Problem> = new Set<Problem>(['refused', 'too-late', 'not-available']);

export class Session {
  private current: SessionState = { step: 'sign-in', ...READY };
  private login: CognitoLogin | null = null;
  /** The tokens that this login has used. The last one is in use. */
  private used: string[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly newLogin: () => CognitoLogin) {}

  /** The same object until something changes, as React's useSyncExternalStore wants it. */
  readonly state = (): SessionState => this.current;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly tokens: TokenSource = {
    current: async () => {
      const token = this.login && (await this.fetchToken(this.login, false));
      if (!token) throw new ApiError('unauthenticated');
      return token;
    },
    renew: (refused) => this.renew(refused),
    ended: (refused) => {
      // A late answer to an older token says nothing about the one in use.
      if (refused === this.used[this.used.length - 1]) this.finish('not-accepted');
    },
  };

  async signIn(email: string, password: string): Promise<void> {
    if (this.current.step !== 'sign-in' || this.current.busy) return;
    const login = this.newLogin();
    this.login = login;
    await this.advance(login, () => login.start(email.trim(), password));
  }

  /** Answers the step on the screen with the new password or the code. */
  async answer(text: string): Promise<void> {
    const { login } = this;
    if (!login || this.current.step === 'signed-in' || this.current.busy) return;
    await this.advance(login, () => login.answer(text));
  }

  /** Signs out, or gives up a sign-in half way. Needs no network. */
  signOut(): void {
    this.finish(null);
  }

  private async advance(login: CognitoLogin, send: () => Promise<NextStep>): Promise<void> {
    if (this.current.step === 'signed-in') return;
    const before = this.current;
    this.show({ ...before, busy: true, notice: null });
    try {
      const next = await send();
      if (this.login !== login) {
        // Given up meanwhile: cancel a login that Cognito has just opened.
        login.end();
      } else if (next.step === 'done') {
        await this.enter(login);
      } else {
        this.show({ ...next, ...READY } as SessionState);
      }
    } catch (error) {
      if (this.login !== login) return;
      const problem = error instanceof LoginError ? error.problem : 'not-available';
      if (before.step === 'sign-in' || START_AGAIN.has(problem)) this.finish(problem);
      else this.show({ ...before, busy: false, notice: problem });
    }
  }

  private async enter(login: CognitoLogin): Promise<void> {
    const token = await login.token(false);
    if (this.login !== login) return;
    if (!token) throw new LoginError('not-available');
    this.used = [token.text];
    this.show({ step: 'signed-in', access: accessFrom(token.claims) });
  }

  private async renew(refused: string): Promise<string | null> {
    const { login } = this;
    // A token of an earlier login must not be replaced by one of this login.
    if (!login || !this.used.includes(refused)) return null;
    const held = await this.fetchToken(login, false);
    return held === refused ? this.fetchToken(login, true) : held;
  }

  /** The login's token, or null when it is over. */
  private async fetchToken(login: CognitoLogin, force: boolean): Promise<string | null> {
    if (this.current.step !== 'signed-in') return null;
    let token;
    try {
      token = await login.token(force);
    } catch {
      throw new ApiError('network');
    }
    if (this.login !== login) return null;
    if (!token) {
      this.finish('ended');
      return null;
    }
    if (!this.used.includes(token.text)) {
      this.used.push(token.text);
      // An administrator may have changed the role since.
      this.show({ step: 'signed-in', access: accessFrom(token.claims) });
    }
    return token.text;
  }

  /** Clears everything first, and asks Cognito only then. */
  private finish(notice: Problem | Ending | null): void {
    const { login } = this;
    this.login = null;
    this.used = [];
    this.show({ step: 'sign-in', busy: false, notice });
    login?.end();
  }

  private show(state: SessionState): void {
    this.current = state;
    this.listeners.forEach((listener) => listener());
  }
}
