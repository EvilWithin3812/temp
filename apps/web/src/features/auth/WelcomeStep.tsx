import { useState, type ReactNode } from 'react';
import { UNIVERSITY_DOMAIN, type SignInError } from '@circle/shared';
import { Button, Icon, Sheet, type IconName } from '../../ui';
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

/** The three promises students need before signing in with their college account. */
const PROMISES: Array<{ icon: IconName; text: string }> = [
  { icon: 'mask', text: 'Anonymous by default' },
  { icon: 'eyeOff', text: 'Not even we can see who posted' },
  { icon: 'shieldCheck', text: 'Every student is verified' },
];

export function WelcomeStep({ notice, onMicrosoft, footer }: WelcomeStepProps) {
  const [howOpen, setHowOpen] = useState(false);
  return (
    <div className={s.step}>
      <h1 className={s.hero}>Where campus<br />actually talks.</h1>
      <p className={s.lead}>Ask, rant, confess, share rides, sell stuff, find a game.</p>
      <ul className={s.promises} aria-label="Your privacy">
        {PROMISES.map((p) => (
          <li key={p.text} className={s.promise}>
            <Icon name={p.icon} size={20} strokeWidth={1.5} />
            <span>{p.text}</span>
          </li>
        ))}
      </ul>
      <span className={s.grow} />
      <button type="button" className={s.how} aria-haspopup="dialog" onClick={() => setHowOpen(true)}>
        How anonymity works
      </button>
      {notice && <div role="alert" className={s.alert}>{NOTICE_TEXT[notice]}</div>}
      <Button variant="ink" block className={s.cta} onClick={onMicrosoft}>
        <MicrosoftLogo />
        Continue with Microsoft
      </Button>
      <p className={s.note}>Currently for Bennett accounts only, <strong>{UNIVERSITY_DOMAIN}</strong></p>
      {footer}

      <Sheet open={howOpen} title="How anonymity works" showTitle onClose={() => setHowOpen(false)}>
        <ul className={s.howList}>
          <li>Signing in with Microsoft only proves you're from Bennett. Your name sits in a separate, locked part of our database that the feed can't read, and your email is never stored in full.</li>
          <li>Anonymous posts and replies show just "Anonymous". Nobody can see who wrote them: not other students, not the university, not us. There's no tool to look it up.</li>
          <li>Posts you choose to sign show your first name (and your course and year, if you allow them). Only Buy &amp; Sell shows your enrollment number.</li>
          <li>Photos and videos have their location removed, on your phone and again on our server.</li>
          <li>What we can't hide is what you write. Details in a post, or a screenshot, can still give you away.</li>
        </ul>
        <Button block onClick={() => setHowOpen(false)}>Got it</Button>
      </Sheet>
    </div>
  );
}
