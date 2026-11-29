import type { Plan } from '@circle/shared';
import { ActionList, Sheet, useToast } from '../../ui';
import { useCancelPlan, useLeavePlan, useSetMuted } from './hooks';

/**
 * Per-plan options: mute (plan changes still notify), leave, or cancel for everyone (organizer).
 * Plan membership: member → left; organizer cancel ends the plan for everyone.
 */
export function PlanOptionsSheet({ plan, onClose }: { plan: Plan | null; onClose: () => void }) {
  const toast = useToast();
  const setMuted = useSetMuted();
  const leave = useLeavePlan();
  const cancel = useCancelPlan();

  if (!plan) return null;

  const items = [
    {
      key: 'mute',
      label: plan.muted ? 'Unmute chat' : 'Mute chat',
      hint: 'Changes and cancellations always come through',
      onSelect: async () => {
        await setMuted.mutateAsync({ planId: plan.id, muted: !plan.muted });
        toast(plan.muted ? 'Chat unmuted' : 'Muted');
        onClose();
      },
    },
    plan.isOrganizer
      ? {
          key: 'cancel',
          label: 'Cancel for everyone',
          danger: true,
          onSelect: async () => {
            await cancel.mutateAsync(plan.id);
            toast('Cancelled. Everyone was notified.');
            onClose();
          },
        }
      : {
          key: 'leave',
          label: 'Leave plan',
          danger: true,
          onSelect: async () => {
            await leave.mutateAsync(plan.id);
            toast('You left the plan and its chat.');
            onClose();
          },
        },
  ];

  return (
    <Sheet open title={plan.title} showTitle onClose={onClose}>
      <ActionList items={items} />
    </Sheet>
  );
}
