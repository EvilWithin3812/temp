import { useId, useState } from 'react';
import { Button } from '../../ui';
import { cx } from '../../lib/cx';
import { CODE_LENGTH, isCompleteCode, UNIVERSITY_DOMAIN, type CodeRejection } from './signInMachine';
import s from './SignIn.module.css';

const REJECTION_COPY: Record<CodeRejection, string> = {
  wrong_code: "That code didn't match. Try again.",
  code_expired: 'That code expired. Send a new one.',
  locked: 'Too many tries. Send a new code.',
};

/** "e23•••07@bennett.edu.in". Only ever shown on this sign-in step. */
export function maskLocalPart(localPart: string): string {
  const visible = localPart.length > 5 ? `${localPart.slice(0, 3)}•••${localPart.slice(-2)}` : `${localPart.slice(0, 1)}•••`;
  return `${visible}${UNIVERSITY_DOMAIN}`;
}

interface CodeStepProps {
  localPart: string;
  verifying: boolean;
  rejection: CodeRejection | null;
  error: string | null;
  resendIn: number;
  onVerify: (code: string) => void;
  onResend: () => void;
}

export function CodeStep({ localPart, verifying, rejection, error, resendIn, onVerify, onResend }: CodeStepProps) {
  const [code, setCode] = useState('');
  const id = useId();
  const message = rejection ? REJECTION_COPY[rejection] : error;
  const complete = isCompleteCode(code);
  return (
    <form
      className={s.step}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !verifying) onVerify(code);
      }}
    >
      <h1 className={s.title}>Enter the code</h1>
      <p className={s.leadSmall}>Sent to {maskLocalPart(localPart)}. Not there? Check Junk.</p>
      <div className={s.codeWrap}>
        {Array.from({ length: CODE_LENGTH }, (_, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cx(s.codeBox, rejection ? s.codeBoxError : i === code.length && s.codeBoxActive)}
          >
            {code[i] ?? ''}
          </span>
        ))}
        <label htmlFor={id} className="visually-hidden">Verification code</label>
        <input
          id={id}
          className={s.codeInput}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          aria-invalid={rejection !== null}
        />
      </div>
      {message && <span role="alert" className={s.error}>{message}</span>}
      <div className={s.codeRow}>
        <span className={s.hint}>Simulated: any 6 digits work</span>
        <button type="button" className={s.resend} disabled={resendIn > 0} onClick={onResend}>
          {resendIn > 0 ? `Resend in 0:${String(resendIn).padStart(2, '0')}` : 'Resend code'}
        </button>
      </div>
      <span className={s.grow} />
      <Button type="submit" block className={s.cta} disabled={!complete || verifying}>
        {verifying ? 'Checking…' : 'Verify'}
      </Button>
    </form>
  );
}
