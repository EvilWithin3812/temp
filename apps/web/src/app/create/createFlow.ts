/**
 * Create flow (UI) state machine — docs/TECH.md → State machines.
 *   closed → menu_open → sheet_open → submitting → done / error
 * `done` and `error` are short-lived: done closes the flow, error returns to the sheet.
 * The Post option isn't a sheet: it routes to the full Compose screen and closes the menu.
 */
export type CreateKind = 'ride' | 'sell' | 'lost' | 'match';

export type CreateFlowState =
  | { status: 'closed' }
  | { status: 'menu_open' }
  | { status: 'sheet_open'; kind: CreateKind }
  | { status: 'submitting'; kind: CreateKind }
  | { status: 'done'; kind: CreateKind }
  | { status: 'error'; kind: CreateKind; message: string };

export type CreateFlowEvent =
  | { type: 'OPEN_MENU' }
  | { type: 'CLOSE' }
  | { type: 'PICK'; kind: CreateKind }
  | { type: 'SUBMIT' }
  | { type: 'SUCCEEDED' }
  | { type: 'FAILED'; message: string }
  | { type: 'RETRY' };

export const initialCreateFlow: CreateFlowState = { status: 'closed' };

export function createFlowReducer(state: CreateFlowState, event: CreateFlowEvent): CreateFlowState {
  switch (state.status) {
    case 'closed':
      if (event.type === 'OPEN_MENU') return { status: 'menu_open' };
      // Explore's section buttons open a sheet directly.
      if (event.type === 'PICK') return { status: 'sheet_open', kind: event.kind };
      return state;
    case 'menu_open':
      if (event.type === 'PICK') return { status: 'sheet_open', kind: event.kind };
      if (event.type === 'CLOSE' || event.type === 'OPEN_MENU') return { status: 'closed' };
      return state;
    case 'sheet_open':
      if (event.type === 'SUBMIT') return { status: 'submitting', kind: state.kind };
      if (event.type === 'CLOSE') return { status: 'closed' };
      return state;
    case 'submitting':
      // Can't close mid-submit: the result must land somewhere.
      if (event.type === 'SUCCEEDED') return { status: 'done', kind: state.kind };
      if (event.type === 'FAILED') return { status: 'error', kind: state.kind, message: event.message };
      return state;
    case 'done':
      if (event.type === 'CLOSE') return { status: 'closed' };
      return state;
    case 'error':
      if (event.type === 'RETRY') return { status: 'sheet_open', kind: state.kind };
      if (event.type === 'SUBMIT') return { status: 'submitting', kind: state.kind };
      if (event.type === 'CLOSE') return { status: 'closed' };
      return state;
  }
}

export const isSheetVisible = (s: CreateFlowState): s is Extract<CreateFlowState, { kind: CreateKind }> =>
  s.status === 'sheet_open' || s.status === 'submitting' || s.status === 'error';
