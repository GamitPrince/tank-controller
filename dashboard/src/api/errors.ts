// What can go wrong talking to the backend, as a screen should say it.
//
// Every failure the real client meets becomes one ApiError with a kind, so a
// hook or a screen never has to read an HTTP status to know what happened.
// The messages are fixed: a server's own detail is not shown, because it is
// not written for an operator.

export type ApiErrorKind =
  | 'unauthenticated'
  | 'forbidden'
  | 'not-found'
  | 'bad-request'
  | 'unavailable'
  | 'server'
  | 'network'
  | 'bad-response'
  | 'not-supported';

const MESSAGES: Record<ApiErrorKind, string> = {
  unauthenticated: 'Not signed in, or the sign-in has expired',
  forbidden: 'This account may not see this data',
  'not-found': 'Tank or device not found',
  'bad-request': 'The server refused the request',
  unavailable: 'The server is not available',
  server: 'The server failed to answer',
  network: 'Could not reach the server',
  'bad-response': 'The server sent a reply the dashboard cannot read',
  'not-supported': 'Not available yet for this range',
};

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** The HTTP status, when there was a response. */
  readonly status: number | null;

  constructor(kind: ApiErrorKind, status: number | null = null) {
    super(MESSAGES[kind]);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

export const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_UNAVAILABLE = 503;
const HTTP_SERVER_ERRORS = 500;

/** The kind of a response that was not 2xx. */
export function kindForStatus(status: number): ApiErrorKind {
  if (status === HTTP_UNAUTHORIZED) return 'unauthenticated';
  if (status === HTTP_FORBIDDEN) return 'forbidden';
  if (status === HTTP_NOT_FOUND) return 'not-found';
  if (status === HTTP_UNAVAILABLE) return 'unavailable';
  if (status >= HTTP_SERVER_ERRORS) return 'server';
  return 'bad-request';
}
