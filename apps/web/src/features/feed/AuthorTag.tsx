import type { PublicAuthor } from '@circle/shared';
import { VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import s from './AuthorTag.module.css';

/** What other students see for an author. Never more than the PublicAuthor allows. */
export function authorLabel(author: PublicAuthor): string {
  switch (author.kind) {
    case 'anonymous':
      return 'Anonymous';
    case 'enrollment':
      return author.enrollment;
  }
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
      {author.kind === 'enrollment' && <VerifiedCheck size={reply ? 14 : 18} />}
      <span className={s.name}>{authorLabel(author)}</span>
    </span>
  );
}
