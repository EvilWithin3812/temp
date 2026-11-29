import { CREATE_SHEETS } from '../../features/create/sheets';
import { isSheetVisible } from './createFlow';
import { useCreateFlow } from './CreateFlowProvider';

/** Renders whichever create sheet the flow machine says is open. */
export function CreateSheetHost() {
  const { state, close } = useCreateFlow();
  if (!isSheetVisible(state)) return null;
  const SheetForKind = CREATE_SHEETS[state.kind];
  return (
    <SheetForKind
      submitting={state.status === 'submitting'}
      error={state.status === 'error' ? state.message : null}
      onClose={close}
    />
  );
}
