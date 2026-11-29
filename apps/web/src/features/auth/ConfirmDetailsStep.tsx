import { useId, useState } from 'react';
import type { Me } from '@circle/shared';
import type { ConfirmDetailsInput, PendingDetails } from '../../api';
import { Button, Segmented, VerifiedCheck } from '../../ui';
import { batchLabel, initials, rideNameOptions } from './details';
import s from './SignIn.module.css';

interface ConfirmDetailsStepProps {
  details: PendingDetails;
  entering: boolean;
  error: string | null;
  onConfirm: (input: ConfirmDetailsInput) => void;
}

/**
 * "Check your details." The name comes from Microsoft when it could be verified; otherwise the
 * student types it. Course and batch come from the enrollment record; staff and faculty have
 * neither, so those rows are left out. No email is shown here.
 */
export function ConfirmDetailsStep({ details, entering, error, onConfirm }: ConfirmDetailsStepProps) {
  const verifiedName = details.fullName;
  const [typedName, setTypedName] = useState('');
  const [style, setStyle] = useState<Me['rideNameStyle']>('first');
  const nameId = useId();

  const fullName = (verifiedName ?? typedName).trim();
  const options = fullName ? rideNameOptions(fullName) : [];
  const rideNameStyle = options.some((o) => o.value === style) ? style : 'first';
  const missing = fullName ? null : 'Type your name';

  return (
    <form
      className={s.step}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing && !entering) onConfirm({ fullName, rideNameStyle });
      }}
    >
      <h1 className={s.title}>You're in.<br />Check your details.</h1>

      <div className={s.card}>
        <div className={s.person}>
          <span className={s.avatar} aria-hidden="true">{initials(fullName)}</span>
          <div className={s.personText}>
            {verifiedName ? (
              <>
                <div className={s.name}>{verifiedName}</div>
                <div className={s.verified}>
                  <VerifiedCheck size={13} />
                  Verified by your university account
                </div>
              </>
            ) : (
              <>
                <label htmlFor={nameId} className={s.nameLabel}>Your full name</label>
                <input
                  id={nameId}
                  className={s.nameInput}
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  placeholder="First and last name"
                  autoComplete="name"
                  maxLength={60}
                />
              </>
            )}
          </div>
        </div>
        <dl className={s.facts}>
          {details.course && <div className={s.fact}><dt>Course</dt><dd>{details.course}</dd></div>}
          {details.enrollment && details.year && (
            <div className={s.fact}><dt>Batch</dt><dd>{batchLabel(details.enrollment, details.year)}</dd></div>
          )}
          <div className={s.fact}><dt>Account</dt><dd>Microsoft · university</dd></div>
        </dl>
      </div>

      {options.length > 1 ? (
        <>
          <div className={s.showAs}>What should plan members call you?</div>
          <Segmented label="What should plan members call you?" options={options} value={rideNameStyle} onChange={setStyle} />
        </>
      ) : (
        options.length === 1 && <p className={s.showAs}>Plan members will see you as {options[0]!.label}.</p>
      )}

      {error && <span role="alert" className={s.error}>{error}</span>}
      <span className={s.grow} />
      <Button type="submit" block className={s.cta} disabled={missing !== null || entering}>
        {entering ? 'Entering…' : (missing ?? 'Enter Circle')}
      </Button>
      <p className={s.fine}>Your posts stay anonymous by default. Your email is never shown.</p>
    </form>
  );
}
