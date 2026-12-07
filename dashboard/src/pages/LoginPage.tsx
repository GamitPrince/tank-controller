import { useNavigate } from 'react-router-dom';
import Button from '@/components/Button';
import Card from '@/components/Card';

/**
 * Placeholder sign-in.
 *
 * ADR-0008 settles on Amazon Cognito, and the user pool does not exist yet
 * (it is on the list blocking any deployment). There is deliberately no
 * password field here: a form that looked real would invite someone to type a
 * credential this page cannot protect.
 */
export default function LoginPage(): JSX.Element {
  const navigate = useNavigate();

  return (
    <div className="surface-page flex min-h-screen items-center justify-center p-md">
      <div className="w-full max-w-sm">
        <Card title="Tank-AI">
          <p className="text-ink text-sm">
            Sign-in is not built yet. Amazon Cognito is wired up in a later story, so this page
            just opens the dashboard with fixture data.
          </p>
          <Button className="mt-md w-full" onClick={() => navigate('/overview')}>
            Open the dashboard
          </Button>
        </Card>
      </div>
    </div>
  );
}
