import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createCognitoLogin } from '@/auth/cognito';
import SessionGate from '@/auth/SessionGate';
import { Session } from '@/auth/session';
import { noticeText, SIGN_IN } from '@/auth/texts';
import { EMAIL, FakeCognito, PASSWORD, passSeconds, POOL, SECRET } from '@/test/fakeCognito';
import { expectNoLeaks } from '@/test/noLeaks';
import { click, keyboard, tab, type } from '@/test/user';
import { ThemeProvider } from '@/theme/ThemeContext';
import { stateColor, type ThemeName } from '@/theme/colors';

let cognito: FakeCognito;
let session: Session;

expectNoLeaks();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  cognito = new FakeCognito();
  session = new Session(() => createCognitoLogin({ ...POOL, fetch: cognito.fetch }));
});

function open(theme: ThemeName = 'day'): void {
  render(
    <ThemeProvider initialTheme={theme}>
      <SessionGate session={session}>
        <p>The pages</p>
      </SessionGate>
    </ThemeProvider>,
  );
}

const emailField = (): HTMLElement => screen.getByLabelText('Email');
const passwordField = (): HTMLElement => screen.getByLabelText('Password');
const press = (name: string | RegExp): Promise<void> =>
  click(screen.getByRole('button', { name }));

async function signIn(): Promise<void> {
  await type(emailField(), EMAIL);
  await type(passwordField(), PASSWORD);
  await press('Sign in');
}

describe('email and password', () => {
  it('signs in by keyboard alone, and keeps the password out of the HTML', async () => {
    open();
    expect(emailField()).toHaveFocus();
    await keyboard(EMAIL);
    await tab();
    await keyboard(PASSWORD);
    expect(passwordField()).toHaveValue(PASSWORD);
    expect(document.documentElement.outerHTML).not.toContain(PASSWORD);
    await keyboard('{Enter}');
    expect(await screen.findByText('The pages')).toBeInTheDocument();
    expect(JSON.stringify(cognito.requests)).not.toContain(PASSWORD);
  });

  it('says what is missing, and sends nothing', async () => {
    open();
    await type(emailField(), EMAIL);
    await press('Sign in');
    expect(screen.getByRole('alert')).toHaveTextContent(SIGN_IN.incomplete);
    expect(cognito.requests).toHaveLength(0);
    await type(passwordField(), 'x');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sends nothing twice while a request runs', async () => {
    const release = cognito.hold();
    open();
    await signIn();
    expect(emailField()).toHaveAttribute('readonly');
    await press('Please wait…');
    await type(passwordField(), '{Enter}');
    release();
    await screen.findByText('The pages');
    expect(cognito.sent('InitiateAuth')).toHaveLength(1);
  });

  it.each(['NotAuthorizedException', 'UserNotFoundException', 'LimitExceededException'])(
    'gives the same answer to %s, and clears only the password',
    async (refusal) => {
      open();
      cognito.refuseNext('RespondToAuthChallenge', refusal);
      await signIn();
      expect(await screen.findByRole('alert')).toHaveTextContent(noticeText('refused'));
      expect(document.body).not.toHaveTextContent(EMAIL);
      expect(emailField()).toHaveValue(EMAIL);
      expect(passwordField()).toHaveValue('');
      expect(passwordField()).toHaveFocus();
      await type(passwordField(), PASSWORD);
      await press('Sign in');
      expect(await screen.findByText('The pages')).toBeInTheDocument();
    },
  );

  it('keeps everything that was typed without a network', async () => {
    cognito.offline = true;
    open();
    await signIn();
    expect(await screen.findByRole('alert', {}, { timeout: 10_000 })).toHaveTextContent(
      'Could not reach the sign-in service. Check the network.',
    );
    expect(passwordField()).toHaveValue(PASSWORD);
  });

  it('shows the typed password only on request', async () => {
    open();
    expect(passwordField()).toHaveAttribute('type', 'password');
    await press('Show: Password');
    expect(passwordField()).toHaveAttribute('type', 'text');
    expect(passwordField()).toHaveAttribute('spellcheck', 'false');
    await press('Hide: Password');
    expect(passwordField()).toHaveAttribute('type', 'password');
  });
});

describe('a step without a screen', () => {
  it('says so without the secret, and leads back to the sign-in', async () => {
    cognito.steps = ['MFA_SETUP'];
    open();
    await signIn();
    await waitFor(() => expect(session.state()).toMatchObject({ step: 'set-up-app' }));
    expect(screen.getByRole('alert')).toHaveTextContent(noticeText('not-available'));
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    await press('Back to sign in');
    expect(emailField()).toHaveValue('');
  });
});

describe('a login that is over', () => {
  it('says why, and that no plant data is shown', async () => {
    open();
    await signIn();
    await screen.findByText('The pages');
    passSeconds(3_600);
    cognito.refuseNext('GetTokensFromRefreshToken', 'NotAuthorizedException');
    await act(() => expect(session.tokens.current()).rejects.toThrow());
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your login has ended. Please sign in again. If it does not work, ask your administrator. ' +
        'This screen shows no plant data now.',
    );
    expect(screen.queryByText('The pages')).not.toBeInTheDocument();
  });

  it.each(['day', 'night'] as const)('shows problems in the %s theme as text with a symbol', async (theme) => {
    open(theme);
    await press('Sign in');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveStyle({ color: stateColor('fault', theme).color });
    expect(alert.querySelector('svg')).toBeInTheDocument();
  });
});
