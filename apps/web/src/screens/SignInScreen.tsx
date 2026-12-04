import { lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { IconButton, Logo } from '../ui';
import { ConfirmDetailsStep } from '../features/auth/ConfirmDetailsStep';
import { parseNotice } from '../features/auth/notice';
import { isPickerOpen, stepOf } from '../features/auth/signInMachine';
import { useSignInFlow } from '../features/auth/useSignInFlow';
import { WelcomeStep } from '../features/auth/WelcomeStep';
import { TestingAs } from '../features/me/TestingAs';
import s from '../features/auth/SignIn.module.css';

/**
 * The simulated Microsoft account picker exists only for the in-browser mock (no VITE_API_URL): the
 * live build sends people to Microsoft's own page, and this condition is folded at build time, so
 * the live build never contains the picker or its sample accounts.
 */
const MicrosoftPicker =
  import.meta.env.VITE_API_URL && import.meta.env.VITE_USE_MOCKS !== 'true'
    ? null
    : lazy(() => import('../features/auth/MicrosoftPicker').then((m) => ({ default: m.MicrosoftPicker })));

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
        )}      </div>

      {step === 'welcome' && (
        <WelcomeStep
          notice={state.status === 'welcome' ? state.notice : undefined}
          onMicrosoft={flow.continueWithMicrosoft}
          footer={import.meta.env.DEV ? <TestingAs onlyWhenAvailable label="Dev only · test as a seeded student" hint="Local API in AUTH_MODE=dev. Per browser tab." /> : undefined}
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

      {isPickerOpen(state) && MicrosoftPicker && (
        <Suspense fallback={null}>
          <MicrosoftPicker state={state} onPick={(account) => void flow.pickAccount(account)} onClose={flow.closePicker} />
        </Suspense>
      )}
    </div>
  );
}
