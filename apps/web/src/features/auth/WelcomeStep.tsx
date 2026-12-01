import type { ReactNode } from 'react';
import { UNIVERSITY_DOMAIN, type SignInError } from '@circle/shared';
import { Button } from '../../ui';
import { MicrosoftLogo } from './MicrosoftLogo';
import { NOTICE_TEXT } from './notice';
import s from './SignIn.module.css';

interface WelcomeStepProps {
  /** Why the last Microsoft sign-in ended without a session. */
  notice?: SignInError;
  onMicrosoft: () => void;
  /** Shown under the Microsoft button (the dev-only "Testing as" picker). */
  footer?: ReactNode;
}

export function WelcomeStep({ notice, onMicrosoft, footer }: WelcomeStepProps) {
  return (
    <div className={s.step}>
      <h1 className={s.hero}>Where campus<br />actually talks.</h1>
      <p className={s.lead}>Talk about campus, share rides, find a game, return what's lost. Currently for Bennett accounts only.</p>
      <span className={s.grow} />
      {notice && <div role="alert" className={s.alert}>{NOTICE_TEXT[notice]}</div>}
      <Button variant="ink" block className={s.cta} onClick={onMicrosoft}>
        <MicrosoftLogo />
        Continue with Microsoft
      </Button>
      <p className={s.note}>Use your university account, <strong>{UNIVERSITY_DOMAIN}</strong></p>
      {footer}
    </div>
  );
}
