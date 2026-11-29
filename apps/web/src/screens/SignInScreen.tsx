import { useNavigate } from 'react-router';
import { IconButton, Logo } from '../ui';
import { ConfirmDetailsStep } from '../features/auth/ConfirmDetailsStep';
import { MicrosoftPicker } from '../features/auth/MicrosoftPicker';
import { isPickerOpen, stepOf } from '../features/auth/signInMachine';
import { useSignInFlow } from '../features/auth/useSignInFlow';
import { WelcomeStep } from '../features/auth/WelcomeStep';
import s from '../features/auth/SignIn.module.css';

/** Sign in: welcome → Continue with Microsoft → check your details → feed. */
export function SignInScreen() {
  const navigate = useNavigate();
  const flow = useSignInFlow(() => navigate('/', { replace: true }));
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
        <span className={s.prototype}>Prototype · sign-in simulated</span>
      </div>

      {step === 'welcome' && <WelcomeStep onMicrosoft={flow.openMicrosoft} />}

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
