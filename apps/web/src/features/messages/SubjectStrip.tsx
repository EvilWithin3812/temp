import type { Conversation } from '@circle/shared';
import { Icon } from '../../ui';
import { rupees } from '../../lib/format';
import { matchTime, needLabel } from '../explore/matchView';
import { roleLabel } from './view';
import s from './SubjectStrip.module.css';

/** What a DM is about, pinned under its header: the listing (title · price · SOLD) or the match. */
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
