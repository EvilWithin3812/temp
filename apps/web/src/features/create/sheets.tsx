import type { ComponentType } from 'react';
import type { CreateKind } from '../../app/create/createFlow';
import { LostSheet } from './LostSheet';
import { MatchSheet } from './MatchSheet';
import { RideSheet } from './RideSheet';
import { SellSheet } from './SellSheet';
import type { CreateSheetProps } from './types';

/** One sheet per create kind. The Create flow host renders whichever the machine has open. */
export const CREATE_SHEETS: Record<CreateKind, ComponentType<CreateSheetProps>> = {
  ride: RideSheet,
  sell: SellSheet,
  lost: LostSheet,
  match: MatchSheet,
};
