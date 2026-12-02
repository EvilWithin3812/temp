import { cx } from '../../lib/cx';
import s from './LostPhoto.module.css';

/** The post's photo (a same-origin `/media/…` URL), or a plain tile when it has none. */
export function LostPhoto({ photoUrl, what, className }: { photoUrl: string | null; what: string; className?: string }) {
  if (!photoUrl) return <span className={cx(s.tile, s.none, className)} role="img" aria-label="No photo" />;
  return <img className={cx(s.tile, className)} src={photoUrl} alt={`Photo of ${what.toLowerCase()}`} />;
}
