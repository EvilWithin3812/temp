import { useNavigate, useSearchParams } from 'react-router';
import { IconButton, Logo } from '../ui';
import { ConfirmDetailsStep } from '../features/auth/ConfirmDetailsStep';
import { MicrosoftPicker } from '../features/auth/MicrosoftPicker';
import { parseNotice } from '../features/auth/notice';
import { isPickerOpen, stepOf } from '../features/auth/signInMachine';
import { useSignInFlow } from '../features/auth/useSignInFlow';
import { WelcomeStep } from '../features/auth/WelcomeStep';
import { TestingAs } from '../features/me/TestingAs';
import s from '../features/auth/SignIn.module.css';

/**
 * Sign in: welcome → Continue with Microsoft → check your details → feed.
 * The API sends the browser back here with `?error=<code>` when Microsoft sign-in fails, or
 * with a pending account (details not confirmed yet), which skips straight to the details.
 */
export function SignInScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Read once: the machine's initial state takes it, later URL changes don't matter.
  const flow = useSignInFlow(() => navigate('/', { replace: true }), parseNotice(params.get('error')));
  const { state } = flow;
  const step = stepOf(state);

  return (
    <div className={s.page}>
      <div className={s.top}>
        {step === 'welcome' ? (
          <span className={s.logo}><Logo /></span>
        ) : (
          <IconButton icon="back" label="Back" className={s.back} onClick={flow.back} disabled={state.status === 'entering'} />
        )}
        {flow.simulated && <span className={s.prototype}>Prototype · sign-in simulated</span>}
      </div>

      {step === 'welcome' && (
        <WelcomeStep
          notice={state.status === 'welcome' ? state.notice : undefined}
          onMicrosoft={flow.continueWithMicrosoft}
          footer={<TestingAs onlyWhenAvailable label="Dev only · test as a seeded student" hint="Local API in AUTH_MODE=dev. Per browser tab." />}
        />
      )}

      {(state.status === 'confirm_details' || state.status === 'entering') && (
        <ConfirmDetailsStep
          details={state.details}
          entering={state.status === 'entering'}
          error={state.status === 'confirm_details' ? state.error : null}
          onConfirm={(input) => void flow.confirm(input)}
        />
      )}

      {isPickerOpen(state) && (
        <MicrosoftPicker state={state} onPick={(account) => void flow.pickAccount(account)} onClose={flow.closePicker} />
      )}
    </div>
  );
}
