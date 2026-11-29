import type { PublicAuthor } from '@circle/shared';
import { VerifiedCheck } from '../../ui';
import { cx } from '../../lib/cx';
import s from './AuthorTag.module.css';

/** Per-thread label colours: Anon 1, Anon 2… Decorative only; the label text carries meaning. */
const ANON_DOTS = ['#2B44FF', '#E07A2E', '#2E9C6A', '#8A5CF6', '#C2417A', '#1F8FA6'] as const;
export const anonDot = (label: number) => ANON_DOTS[(label - 1) % ANON_DOTS.length];

/** What other students see for an author. Never more than the PublicAuthor allows. */
export function authorLabel(author: PublicAuthor): string {
  switch (author.kind) {
    case 'anonymous':
      return 'Anonymous';
    case 'anon_label':
      return `Anon ${author.label}`;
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
      {author.kind === 'anon_label' && <span className={s.dot} style={{ background: anonDot(author.label) }} aria-hidden="true" />}
      {author.kind === 'enrollment' && <VerifiedCheck size={reply ? 14 : 18} />}
      <span className={s.name}>{authorLabel(author)}</span>
    </span>
  );
}
