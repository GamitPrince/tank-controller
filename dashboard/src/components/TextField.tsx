import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { HIDE, SHOW } from '@/auth/texts';

interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Shown above the field. Also names it for a screen reader. */
  label: string;
}

/**
 * One line of text, 56 px high for gloves. A password gets a button that shows it.
 *
 * It is never given a `value`: React would copy that into the page's HTML, and a
 * password must not stand there. The form reads the field when it is sent.
 */
export default function TextField({ label, type = 'text', ...rest }: TextFieldProps): JSX.Element {
  const id = useId();
  const [isShown, setShown] = useState(false);
  const isPassword = type === 'password';
  const Icon = isShown ? EyeOff : Eye;

  return (
    <div>
      <label htmlFor={id} className="text-ink mb-1 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && isShown ? 'text' : type}
          // A shown password is ordinary text to the browser, which could correct it
          // or send it to a spelling service.
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className={`surface-panel text-value border-strong h-14 w-full rounded-lg px-3 text-lg ${
            isPassword ? 'pr-28' : ''
          }`}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={(): void => setShown(!isShown)}
            aria-label={`${isShown ? HIDE : SHOW} ${label.toLowerCase()}`}
            className="text-ink absolute right-0 top-0 flex h-14 items-center gap-2 px-4 text-sm font-medium"
          >
            <Icon size={20} aria-hidden />
            {isShown ? HIDE : SHOW}
          </button>
        )}
      </div>
    </div>
  );
}
