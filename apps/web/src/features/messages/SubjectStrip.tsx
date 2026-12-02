import type { Conversation } from '@circle/shared';
import { Icon } from '../../ui';
import { rupees } from '../../lib/format';
import { matchTime, needLabel } from '../explore/matchView';
import { seatsLeftLabel, seatStatusLabel } from '../explore/rideView';
import { LostPhoto } from '../lostfound/LostPhoto';
import { closedTag, kindLabel } from '../lostfound/view';
import { roleLabel } from './view';
import s from './SubjectStrip.module.css';

/**
 * What a DM is about, pinned under its header: the listing (title · price · SOLD), the match
 * (sport · time · Need N) or the ride (destination · time · seats left / No seats left).
 */
export function SubjectStrip({ conversation: c }: { conversation: Conversation }) {
  const subject = c.subject;
  if (subject.kind === 'listing') {
    return (
      <section className={s.strip} aria-label="Listing">
        <span className={s.photo} aria-hidden="true" />
        <span className={s.text}>
          <span className={s.title}>{subject.title}</span>
          <span className={s.meta}>
            <span className={s.strong}>{rupees(subject.pricePaise)}</span>
            {subject.status === 'sold' && <span className={s.soldTag}>SOLD</span>}
          </span>
        </span>
        <span className={s.role}>{roleLabel(c.role)}</span>
      </section>
    );
  }
  if (subject.kind === 'lost') {
    const tag = closedTag({ kind: subject.itemKind, status: subject.status });
    return (
      <section className={s.strip} aria-label="Lost and found post">
        <span className={s.photo} aria-hidden="true">
          <LostPhoto photoUrl={subject.photoUrl} what={subject.what} className={s.photoImg} />
        </span>
        <span className={s.text}>
          <span className={s.title}>{subject.what}</span>
          <span className={s.meta}>
            {kindLabel(subject.itemKind)}
            {tag && <span className={s.soldTag}>{tag}</span>}
          </span>
        </span>
        <span className={s.role}>{roleLabel(c.role)}</span>
      </section>
    );
  }
  if (subject.kind === 'ride') {
    return (
      <section className={s.strip} aria-label="Ride">
        <span className={s.photo} aria-hidden="true">
          <Icon name="car" size={22} />
        </span>
        <span className={s.text}>
          <span className={s.title}>{subject.destination}</span>
          <span className={s.meta}>
            {matchTime(subject.departAt)}
            <span aria-hidden="true">·</span>
            <span className={s.need}>{subject.status === 'open' || subject.status === 'full' ? seatsLeftLabel(subject) : seatStatusLabel(subject)}</span>
          </span>
        </span>
        <span className={s.role}>{roleLabel(c.role, subject.kind)}</span>
      </section>
    );
  }
  const upcoming = subject.status === 'recruiting' || subject.status === 'full';
  return (
    <section className={s.strip} aria-label="Match">
      <span className={s.photo} aria-hidden="true">
        <Icon name="ball" size={22} />
      </span>
      <span className={s.text}>
        <span className={s.title}>{subject.sport}</span>
        <span className={s.meta}>
          {matchTime(subject.startsAt)}
          <span aria-hidden="true">·</span>
          <span className={s.need}>{upcoming ? needLabel(subject) : subject.status === 'played' ? 'Played' : 'Cancelled'}</span>
        </span>
      </span>
      <span className={s.role}>{roleLabel(c.role)}</span>
    </section>
  );
}
