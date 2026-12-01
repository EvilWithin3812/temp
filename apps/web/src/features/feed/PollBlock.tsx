import { useState } from 'react';
import type { PollView } from '@circle/shared';
import { ApiError } from '../../api';
import { useToast } from '../../ui';
import { cx } from '../../lib/cx';
import { feedErrorText } from './feedErrors';
import { useVote } from './hooks';
import { isPollClosed, pollMeta, pollPercents } from './poll';
import s from './PostCard.module.css';

/** "You already voted." / "This poll has closed." come from the server as they are. */
const voteErrorText = (err: unknown) =>
  err instanceof ApiError && err.code === 'conflict' ? err.message : feedErrorText(err, "Couldn't save your vote. Try again.");

/** Not voted: tappable options, no totals. Voted, or closed (everyone): percentage bars, your pick in cobalt. */
export function PollBlock({ postId, poll }: { postId: string; poll: PollView }) {
  const vote = useVote();
  const toast = useToast();
  const [now] = useState(() => Date.now());
  const closed = isPollClosed(poll, now);
  const percents = poll.status === 'not_voted' ? [] : pollPercents(poll.options);

  return (
    <>
      <div className={s.poll} role="group" aria-label="Poll">
        {poll.status === 'not_voted'
          ? poll.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className={s.option}
                disabled={closed || vote.isPending}
                onClick={() => vote.mutate({ postId, optionId: o.id }, { onError: (err) => toast(voteErrorText(err)) })}
              >
                {o.label}
                <span className={s.radio} aria-hidden="true" />
              </button>
            ))
          : poll.options.map((o, i) => {
              const pct = percents[i] ?? 0;
              const mine = o.id === poll.myOptionId;
              return (
                <div key={o.id} className={cx(s.result, mine && s.mine)}>
                  <div className={s.resultRow}>
                    <span>
                      {o.label}
                      {mine && <span className="visually-hidden"> (your vote)</span>}
                    </span>
                    <span>{pct}%</span>
                  </div>
                  <div className={s.bar} aria-hidden="true">
                    <div className={cx(s.barFill, mine && s.barMine)} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
      </div>
      <div className={s.pollMeta}>{pollMeta(poll, now)}</div>
    </>
  );
}
