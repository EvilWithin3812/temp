import { describe, expect, it } from 'vitest';
import { createFlowReducer as r, initialCreateFlow, type CreateFlowEvent, type CreateFlowState } from './createFlow';

const run = (events: CreateFlowEvent[], from: CreateFlowState = initialCreateFlow) => events.reduce(r, from);

describe('create flow machine', () => {
  it('goes closed → menu → sheet → submitting → done → closed', () => {
    const states = [initialCreateFlow];
    for (const e of [{ type: 'OPEN_MENU' }, { type: 'PICK', kind: 'ride' }, { type: 'SUBMIT' }, { type: 'SUCCEEDED' }, { type: 'CLOSE' }] as CreateFlowEvent[]) {
      states.push(r(states.at(-1)!, e));
    }
    expect(states.map((s) => s.status)).toEqual(['closed', 'menu_open', 'sheet_open', 'submitting', 'done', 'closed']);
  });

  it('returns to the sheet after an error and can retry', () => {
    const s = run([{ type: 'OPEN_MENU' }, { type: 'PICK', kind: 'sell' }, { type: 'SUBMIT' }, { type: 'FAILED', message: 'x' }]);
    expect(s).toEqual({ status: 'error', kind: 'sell', message: 'x' });
    expect(r(s, { type: 'SUBMIT' }).status).toBe('submitting');
    expect(r(s, { type: 'RETRY' })).toEqual({ status: 'sheet_open', kind: 'sell' });
  });

  it('ignores close while submitting', () => {
    const s = run([{ type: 'PICK', kind: 'lost' }, { type: 'SUBMIT' }, { type: 'CLOSE' }]);
    expect(s.status).toBe('submitting');
  });

  it('ignores events that are not allowed', () => {
    expect(r(initialCreateFlow, { type: 'SUBMIT' })).toBe(initialCreateFlow);
    expect(r({ status: 'menu_open' }, { type: 'SUCCEEDED' })).toEqual({ status: 'menu_open' });
  });
});
