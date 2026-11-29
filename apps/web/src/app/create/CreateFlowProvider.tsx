import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from 'react';
import { createFlowReducer, initialCreateFlow, type CreateFlowState, type CreateKind } from './createFlow';

interface CreateFlowApi {
  state: CreateFlowState;
  openMenu: () => void;
  close: () => void;
  pick: (kind: CreateKind) => void;
  /**
   * Run a create request through the machine. Resolves with the result on success
   * (the sheet then closes), or `undefined` on failure (the sheet stays open with the error).
   */
  submit: <T>(request: () => Promise<T>) => Promise<T | undefined>;
}

const Ctx = createContext<CreateFlowApi | null>(null);

export function CreateFlowProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(createFlowReducer, initialCreateFlow);

  const submit = useCallback(async <T,>(request: () => Promise<T>) => {
    dispatch({ type: 'SUBMIT' });
    try {
      const result = await request();
      dispatch({ type: 'SUCCEEDED' });
      dispatch({ type: 'CLOSE' });
      return result;
    } catch (err) {
      dispatch({ type: 'FAILED', message: err instanceof Error ? err.message : 'Something went wrong' });
      return undefined;
    }
  }, []);

  // Stable callbacks: sheets key effects (focus, Escape) on these, so they must not change per state.
  const openMenu = useCallback(() => dispatch({ type: 'OPEN_MENU' }), []);
  const close = useCallback(() => dispatch({ type: 'CLOSE' }), []);
  const pick = useCallback((kind: CreateKind) => dispatch({ type: 'PICK', kind }), []);

  const value = useMemo<CreateFlowApi>(() => ({ state, openMenu, close, pick, submit }), [state, openMenu, close, pick, submit]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCreateFlow(): CreateFlowApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCreateFlow must be used inside <CreateFlowProvider>');
  return ctx;
}
