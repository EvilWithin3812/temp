import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Match } from '@circle/shared';
import { Button } from '../../ui';
import { cx } from '../../lib/cx';
import { memberMeta } from '../groupChat/view';
import type { RemoveTarget } from '../groupChat/GroupChatView';
import { MY_REQUESTS_PATH } from '../plans/planItems';
import { dmPath, useMessageOrganizer, useRequestToJoin } from '../sports/hooks';
import { LeaveGameSheet } from '../sports/LeaveGameSheet';
import { RemovePlayerSheet } from '../sports/RemovePlayerSheet';
import {
  canLeaveMatch, gameChatPath, guestsLabel, matchAction, matchNotice, needLabel, nextOrganizerName, playersLabel,
} from './matchView';
import { longDate, splitClock } from './rideView';
import s from './RideDetail.module.css';

/**
 * Game detail (`/games/:id`, same look as the ride page): sport, time, venue and level, players in,
 * who's playing (first names only, plus the friends the organizer brings), and the actions that fit.
 * Asking to join opens a private DM with the organizer; the organizer and accepted players also
 * share the game's group chat. The organizer can remove a player (with a confirm step).
 */
export function MatchDetail({ match }: { match: Match }) {
  const playingId = useId();
  const { time, ampm } = splitClock(match.startsAt);
  const [removing, setRemoving] = useState<RemoveTarget | null>(null);
  // `requestId` only reaches the organizer; removing needs the game to be on and not started.
  const canRemove = match.isMine && canLeaveMatch({ status: match.status, startsAt: match.startsAt, inGame: true });
  const organizer = match.organizer.name;
  const upcoming = match.status === 'recruiting' || match.status === 'full';
  const notice = matchNotice(match);

  return (
    <>
      <div className={s.body}>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        <div className={s.eyebrow}>Game · {longDate(match.startsAt)}</div>
        <div className={s.time}>
          {time}
          <span className={s.ampm}>{ampm}</span>
        </div>
        <h1 className={s.heading}>{match.sport}</h1>
        <p className={s.timeLine}>Organized by {organizer}</p>

        <dl className={s.facts}>
          {match.venue && (
            <div className={s.fact}>
              <dt>Where</dt>
              <dd>{match.venue}</dd>
            </div>
          )}
          {match.level && (
            <div className={s.fact}>
              <dt>Level</dt>
              <dd>{match.level}</dd>
            </div>
          )}
          <div className={s.fact}>
            <dt>Players</dt>
            <dd>{playersLabel(match)}{upcoming && ` · ${needLabel(match)}`}</dd>
          </div>
        </dl>

        <section className={s.going} aria-labelledby={playingId}>
          <h2 id={playingId} className={s.eyebrow}>Playing</h2>
          <ul className={s.members}>
            {/* First names only: no course, year, enrollment number or email. */}
            {match.members.map((m, i) => {
              const meta = memberMeta(m, 'organizer');
              return (
                <li key={`${i}:${m.name}`} className={s.member}>
                  <span className={cx(s.avatar, m.isOrganizer && s.avatarOrganizer)} aria-hidden="true">
                    {m.name.charAt(0).toUpperCase()}
                  </span>
                  <span className={s.memberText}>
                    <span className={s.memberName}>{m.name}</span>
                    {meta && <span className={s.memberMeta}>{meta}</span>}
                  </span>
                  {canRemove && m.requestId && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => setRemoving({ requestId: m.requestId!, name: m.name })}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              );
            })}
            {match.guests > 0 && (
              <li className={s.member}>
                <span className={s.avatar} aria-hidden="true">+{match.guests}</span>
                <span className={s.memberText}>
                  <span className={s.memberName}>{guestsLabel(match.guests)}</span>
                  <span className={s.memberMeta}>Coming with {match.members[0]?.isMe ? 'you' : organizer}</span>
                </span>
              </li>
            )}
          </ul>
        </section>
        <RemovePlayerSheet target={removing} onClose={() => setRemoving(null)} />

        <p className={s.disclaimer}>You sort out the court and the gear yourselves. Court booking is coming soon.</p>
      </div>

      <footer className={s.footer}>
        <MatchActions match={match} />
      </footer>
    </>
  );
}

function MatchActions({ match }: { match: Match }) {
  const requesting = useRequestToJoin();
  const messaging = useMessageOrganizer();
  const navigate = useNavigate();
  const organizer = match.organizer.name;
  const [leaving, setLeaving] = useState(false);
  const busy = requesting.pendingId === match.id || messaging.pendingId === match.id;

  const closedFor = (label: string, hint?: string) => (
    <>
      <Button block disabled>{label}</Button>
      {hint && <span className={s.hint}>{hint}</span>}
    </>
  );
  /** My DM with the organizer: open it, or start it (without asking to join). */
  const message = (variant: 'primary' | 'secondary') => (
    <Button
      block
      variant={variant}
      disabled={busy}
      onClick={() => (match.conversationId ? navigate(dmPath(match.conversationId)) : void messaging.start(match.id))}
    >
      Message {organizer}
    </Button>
  );

  const leavable = canLeaveMatch({ status: match.status, startsAt: match.startsAt, inGame: match.inGroupChat });
  const groupChat = match.inGroupChat && (
    <Button block onClick={() => navigate(gameChatPath(match.id))}>Open group chat</Button>
  );

  switch (matchAction(match)) {
    case 'yours':
      return (
        <>
          {groupChat}
          <Button variant="secondary" block onClick={() => navigate(MY_REQUESTS_PATH)}>Join requests</Button>
          {leavable && (
            <>
              <Button block size="md" variant="danger" onClick={() => setLeaving(true)}>Leave game</Button>
              <LeaveGameSheet
                target={leaving ? { role: 'organizer', matchId: match.id, nextOrganizer: nextOrganizerName(match) } : null}
                onClose={() => setLeaving(false)}
              />
            </>
          )}
        </>
      );
    case 'join':
    case 'ask_again':
      return (
        <>
          <Button block disabled={busy} aria-busy={requesting.pendingId === match.id} onClick={() => void requesting.start(match.id)}>
            {requesting.pendingId === match.id ? 'Sending…' : matchAction(match) === 'join' ? "I'm in" : 'Ask again'}
          </Button>
          {message('secondary')}
          <span className={s.hint}>Opens a private chat with {organizer}</span>
        </>
      );
    case 'requested':
      return (
        <>
          {message('primary')}
          <span className={s.hint}>Requested · waiting for {organizer}</span>
        </>
      );
    case 'accepted':
      return (
        <>
          {groupChat}
          {message('secondary')}
          <span className={s.hint}>You're in</span>
          {leavable && (
            <>
              <Button block size="md" variant="danger" onClick={() => setLeaving(true)}>Leave game</Button>
              <LeaveGameSheet
                target={leaving ? { role: 'player', matchId: match.id, organizer, conversationId: match.conversationId } : null}
                onClose={() => setLeaving(false)}
              />
            </>
          )}
        </>
      );
    case 'removed':
      return closedFor('Removed from this game', 'The organizer removed you from this game');
    case 'message':
      return (
        <>
          {message('primary')}
          <span className={s.hint}>This game is full</span>
        </>
      );
    case 'cancelled':
      return closedFor('Game cancelled');
    case 'played':
      return closedFor(match.status === 'played' ? 'This game was played' : 'This game has started');
  }
}
