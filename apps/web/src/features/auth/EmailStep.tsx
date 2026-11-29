import { useId, useState } from 'react';
import { Button } from '../../ui';
import { cx } from '../../lib/cx';
import { toLocalPart, UNIVERSITY_DOMAIN } from './signInMachine';
import s from './SignIn.module.css';

interface EmailStepProps {
  initialLocalPart: string;
  invalid: boolean;
  error: string | null;
  sending: boolean;
  onSubmit: (localPart: string) => void;
}

export function EmailStep({ initialLocalPart, invalid, error, sending, onSubmit }: EmailStepProps) {
  const [value, setValue] = useState(initialLocalPart);
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <form
      className={s.step}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!sending) onSubmit(value);
      }}
    >
      <h1 className={s.title}>Get a code<br />by email</h1>
      <p className={s.leadSmall}>We'll send a 6-digit code to your university inbox.</p>
      <label htmlFor={id} className={s.label}>University email</label>
      <div className={cx(s.emailBox, invalid && s.emailBoxInvalid)}>
        <input
          id={id}
          className={s.emailInput}
          value={value}
          onChange={(e) => setValue(toLocalPart(e.target.value))}
          placeholder="e23bbau0107"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={invalid || error ? errorId : undefined}
        />
        <span className={s.domain} aria-hidden="true">{UNIVERSITY_DOMAIN}</span>
      </div>
      {(invalid || error) && (
        <span id={errorId} role="alert" className={s.error}>
          {invalid ? `Enter the part before ${UNIVERSITY_DOMAIN}` : error}
        </span>
      )}
      <span className={s.grow} />
      <Button type="submit" block className={s.cta} disabled={sending}>
        {sending ? 'Sending…' : 'Send code'}
      </Button>
      <p className={s.fine}>Your email only proves you're a student. It's never shown to anyone.</p>
    </form>
  );
}
