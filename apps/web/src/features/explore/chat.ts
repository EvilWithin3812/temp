import type { Plan } from '@circle/shared';
import { useNavigate } from 'react-router';
import { useToast } from '../../ui';
import { usePlans } from '../plans/hooks';
import { useJoinRide } from './hooks';

/** The plan (and so the group chat) behind a ride the student is in, once Plans has loaded. Matches have no group chat. */
export function usePlanFor(kind: Plan['kind'], refId: string): Plan | undefined {
  return usePlans().data?.find((p) => p.kind === kind && p.refId === refId);
}

export const planChatPath = (planId: string) => `/plans/${planId}`;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

/** Join a ride, then open its chat straight away. Failures (e.g. it just filled up) show as a toast. */
export function useJoinRideAndOpenChat() {
  const join = useJoinRide();
  const navigate = useNavigate();
  const toast = useToast();
  const run = async (rideId: string) => {
    try {
      const { planId } = await join.mutateAsync(rideId);
      navigate(planChatPath(planId));
    } catch (err) {
      toast(messageOf(err));
    }
  };
  return { join: run, pendingId: join.isPending ? join.variables : undefined };
}
