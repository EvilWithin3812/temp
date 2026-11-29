import { Button } from '../../ui';
import { MicrosoftLogo } from './MicrosoftLogo';
import { UNIVERSITY_DOMAIN } from './signInMachine';
import s from './SignIn.module.css';

export function WelcomeStep({ onMicrosoft, onEmail }: { onMicrosoft: () => void; onEmail: () => void }) {
  return (
    <div className={s.step}>
      <h1 className={s.hero}>Where campus<br />actually talks.</h1>
      <p className={s.lead}>Talk about campus, share rides, find a game, return what's lost. Verified students only.</p>
      <span className={s.grow} />
      <Button variant="ink" block className={s.cta} onClick={onMicrosoft}>
        <MicrosoftLogo />
        Continue with Microsoft
      </Button>
      <p className={s.note}>Use your university account, <strong>{UNIVERSITY_DOMAIN}</strong></p>
      <div className={s.divider}>trouble signing in?</div>
      <button type="button" className={s.textLink} onClick={onEmail}>Email me a code instead</button>
    </div>
  );
}
