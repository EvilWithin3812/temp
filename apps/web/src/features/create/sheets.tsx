import type { ComponentType } from 'react';
import type { CreateKind } from '../../app/create/createFlow';
import type { CreateSheetProps } from './types';
import { Sheet } from '../../ui';

/** Placeholder until each sheet is built. Replace entries in CREATE_SHEETS one by one. */
function Placeholder({ title }: { title: string }) {
  return function PlaceholderSheet({ onClose }: CreateSheetProps) {
    return (
      <Sheet open title={title} variant="full" onClose={onClose}>
        <p>Coming soon.</p>
      </Sheet>
    );
  };
}

export const CREATE_SHEETS: Record<CreateKind, ComponentType<CreateSheetProps>> = {
  ride: Placeholder({ title: 'New ride' }),
  sell: Placeholder({ title: 'Sell something' }),
  lost: Placeholder({ title: 'Lost or found' }),
  match: Placeholder({ title: 'Find players' }),
};
