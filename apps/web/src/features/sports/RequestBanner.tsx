import type { Conversation } from '@circle/shared';
import { Button, useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { useDecideRequest, useRequestToJoin, useWithdrawRequest } from './hooks';
import { requestBanner, type MatchSubject, type RequestAction } from './requestView';
import s from './RequestBanner.module.css';

const LABELS: Record<RequestAction, string> = {
  accept: 'Accept',
  decline: 'Decline',
  withdraw: 'Withdraw',
  ask_again: 'Ask again',
  request: "I'm in",
};

/**
 * The join request inside a match DM. The organizer accepts (fills a spot) or declines;
 * the player sees where it stands and can withdraw or ask again.
 */
export function RequestBanner({ conversation: c, subject }: { conversation: Conversation; subject: MatchSubject }) {
  const decide = useDecideRequest(c.id);
  const withdraw = useWithdrawRequest(c.id);
  const ask = useRequestToJoin({ openDm: false });
  const toast = useToast();
  const banner = requestBanner({ role: c.role, other: c.other, subject });
  if (!banner) return null;

  const busy = decide.isPending || withdraw.isPending || ask.pendingId !== undefined;
  const requestId = subject.request?.id;

  const run = async (action: RequestAction) => {
    try {
      if ((action === 'accept' || action === 'decline') && requestId) {
        await decide.mutateAsync({ requestId, decision: action });
      } else if (action === 'withdraw' && requestId) {
        await withdraw.mutateAsync(requestId);
      } else if (action === 'ask_again' || action === 'request') {
        await ask.start(subject.id); // shows its own toast on failure
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Something went wrong');
    }
  };

  return (
    <section className={cx(s.banner, s[banner.tone])} aria-label="Join request">
      <p className={s.text} aria-live="polite">{banner.text}</p>
      {banner.actions.length > 0 && (
        <div className={s.actions}>
          {banner.actions.map((action) => (
            <Button
              key={action}
              size="md"
              variant={action === 'decline' ? 'secondary' : action === 'withdraw' ? 'ghost' : 'primary'}
              disabled={busy}
              onClick={() => void run(action)}
            >
              {LABELS[action]}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
