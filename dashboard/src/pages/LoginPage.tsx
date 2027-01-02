import Card from '@/components/Card';
import TextField from '@/components/TextField';
import type { Session } from '@/auth/session';
import { APP_TITLE, noticeText, SIGN_IN } from '@/auth/texts';
import StepForm, { BackButton, Notice, NOTICE_ID, type OpenState } from './login/StepForm';

interface StepProps {
  session: Session;
  state: OpenState;
}

function SignIn({ session, state }: StepProps): JSX.Element {
  return (
    <StepForm
      title={SIGN_IN.title}
      submit={SIGN_IN.submit}
      help={SIGN_IN.help}
      state={state}
      onSubmit={(read) => {
        const email = read('email').trim();
        const password = read('password');
        if (!email || !password) return SIGN_IN.incomplete;
        void session.signIn(email, password);
        return null;
      }}
    >
      <TextField
        label={SIGN_IN.email}
        name="email"
        type="email"
        autoComplete="username"
        autoFocus
        readOnly={state.busy}
        aria-describedby={NOTICE_ID}
      />
      <TextField
        label={SIGN_IN.password}
        name="password"
        type="password"
        autoComplete="current-password"
        readOnly={state.busy}
        data-retype
      />
    </StepForm>
  );
}

/** A step without a screen: says so, and leads back instead of into an empty page. */
function NotAvailable({ session }: StepProps): JSX.Element {
  return (
    <Card title={SIGN_IN.title}>
      <Notice text={noticeText('not-available')} />
      <BackButton onBack={() => session.signOut()} />
    </Card>
  );
}

/** Draws the step that the session is at. It decides nothing about the login itself. */
export default function LoginPage(props: StepProps): JSX.Element {
  const Step = props.state.step === 'sign-in' ? SignIn : NotAvailable;

  return (
    <main className="surface-page flex min-h-screen items-center justify-center p-md">
      <div className="w-full max-w-md">
        <h1 className="text-value mb-md text-center text-2xl font-semibold">{APP_TITLE}</h1>
        <Step {...props} />
      </div>
    </main>
  );
}
