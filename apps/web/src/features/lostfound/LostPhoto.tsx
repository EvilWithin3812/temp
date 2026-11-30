import { cx } from '../../lib/cx';
import { useLostPhoto } from './hooks';
import s from './LostPhoto.module.css';

/** The post's photo, or a plain tile when it has none (or while it loads). */
export function LostPhoto({ item, className }: { item: { id: string; hasPhoto: boolean; what: string }; className?: string }) {
  const photo = useLostPhoto(item.id, item.hasPhoto);
  if (!item.hasPhoto) return <span className={cx(s.tile, s.none, className)} role="img" aria-label="No photo" />;
  return photo.data ? (
    <img className={cx(s.tile, className)} src={photo.data} alt={`Photo of ${item.what.toLowerCase()}`} />
  ) : (
    <span className={cx(s.tile, className)} role="img" aria-label={`Photo of ${item.what.toLowerCase()}`} aria-busy={photo.isPending} />
  );
}
