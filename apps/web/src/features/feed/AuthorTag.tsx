import type { PublicAuthor } from '@circle/shared';
import { VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import { ordinalYear } from '../me/visibility';
import s from './AuthorTag.module.css';

/** What other students see for an author: "Anonymous" or the first name. Never more than the PublicAuthor allows. */
export function authorLabel(author: PublicAuthor): string {
  switch (author.kind) {
    case 'anonymous':
      return 'Anonymous';
    case 'named':
      return author.name;
  }
}

/** A named author's course and year, if they show them ("B.Tech CSE · 3rd year"); otherwise empty. */
export function authorDetail(author: PublicAuthor): string {
  if (author.kind !== 'named') return '';
  return [author.course, author.year ? ordinalYear(author.year) : undefined].filter(Boolean).join(' · ');
}

interface AuthorTagProps {
  author: PublicAuthor;
  isOp?: boolean;
  /** `post`: card footer. `reply`: thread reply header. */
  variant?: 'post' | 'reply';
}

export function AuthorTag({ author, isOp = false, variant = 'post' }: AuthorTagProps) {
  const reply = variant === 'reply';
  return (
    <span className={cx(s.tag, reply && s.reply)}>
      {isOp && <span className={s.op}>OP</span>}
      {author.kind === 'anonymous' && !isOp && !reply && <span className={s.ghost} aria-hidden="true" />}
      {author.kind === 'named' && <VerifiedCheck size={reply ? 14 : 18} />}
      <span className={s.name}>{authorLabel(author)}</span>
      {authorDetail(author) && <span className={s.detail}>{authorDetail(author)}</span>}
    </span>
  );
}
