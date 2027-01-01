// Where the HTTP client gets the access token from (S-204).
//
// The client asks before every request instead of holding a token, because a
// signed-in user's token is replaced about once an hour.

import { ApiError } from './errors';

export interface TokenSource {
  /** The token to send now. Rejects with an ApiError when there is none. */
  current(): Promise<string>;
  /**
   * A token to use instead of one that the backend refused, or null when there is
   * no other. Rejects when that cannot be found out now, for example offline.
   */
  renew(refused: string): Promise<string | null>;
  /** The backend refused this token and there is no way on, so its login is over. */
  ended(refused: string): void;
}

/** The developer's own token from .env.local: nothing renews it, and no login ends. */
export function fixedToken(token: string): TokenSource {
  return {
    current: async () => token,
    renew: async () => null,
    ended: () => undefined,
  };
}

/** Nobody is signed in, so no request goes out. The session of src/auth/session.ts takes this place in S-204's step 3. */
export const signedOut: TokenSource = {
  current: async () => {
    throw new ApiError('unauthenticated');
  },
  renew: async () => null,
  ended: () => undefined,
};
