import { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import Button from '@/components/Button';
import Card from '@/components/Card';
import type { SessionState } from '@/auth/session';
import { BACK, noticeText, PLEASE_WAIT } from '@/auth/texts';
import { stateColor } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

/** Every state that has a screen of its own here. */
export type OpenState = Exclude<SessionState, { step: 'signed-in' }>;

/** Names the message, so that the first field of a step is read out with it. */
export const NOTICE_ID = 'login-notice';

/** What went wrong: text with a symbol, read aloud as soon as it appears. */
export function Notice({ text }: { text: string }): JSX.Element {
  const { theme } = useTheme();
  return (
    <p
      role="alert"
      id={NOTICE_ID}
      className="mb-md flex gap-2 text-base font-medium"
      style={{ color: stateColor('fault', theme).color }}
    >
      <AlertCircle size={22} aria-hidden className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </p>
  );
}

/** The way out of a step that somebody does not want or cannot finish. */
export function BackButton({ onBack }: { onBack: () => void }): JSX.Element {
  return (
    <Button className="mt-sm w-full opacity-100" onClick={onBack}>
      {BACK}
    </Button>
  );
}

interface StepFormProps {
  title: string;
  submit: string;
  help?: string;
  state: OpenState;
  /** Sends the answer, or returns what is still missing in it. */
  onSubmit: (read: (field: string) => string) => string | null;
  onBack?: () => void;
  children: React.ReactNode;
}

/** One step of the sign-in: what went wrong, the fields, and one button. */
export default function StepForm({
  title,
  submit,
  help,
  state: { busy, notice },
  onSubmit,
  onBack,
  children,
}: StepFormProps): JSX.Element {
  const form = useRef<HTMLFormElement>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const message = missing ?? (notice && noticeText(notice));

  useEffect(() => {
    if (!notice || notice === 'no-connection') return;
    // What was refused is no use a second time, and deleting it is hard with gloves.
    const refused = form.current?.querySelector<HTMLInputElement>('input[data-retype]');
    if (refused?.value) {
      refused.value = '';
      refused.focus();
    }
  }, [notice]);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const content = new FormData(event.currentTarget);
    setMissing(onSubmit((field) => String(content.get(field) ?? '')));
  }

  return (
    <Card title={title}>
      {message && <Notice text={message} />}
      <form
        ref={form}
        noValidate
        onSubmit={handleSubmit}
        // What was missing may be there now.
        onInput={() => setMissing(null)}
        className="space-y-md"
      >
        {children}
        {/* Not disabled while it waits, because that would take the focus away. */}
        <Button type="submit" variant="primary" aria-disabled={busy} className="w-full">
          {busy ? PLEASE_WAIT : submit}
        </Button>
      </form>
      {onBack && <BackButton onBack={onBack} />}
      {help && <p className="text-ink mt-md text-sm">{help}</p>}
    </Card>
  );
}
