import { plural } from '../../lib/format';
import { Button } from '../../ui';
import s from './Feed.module.css';

interface NewPostsPillProps {
  count: number;
  onShow: () => void;
}

/**
 * "N new posts ↑", floating over the top of the list so nothing moves while you read. The live
 * region stays mounted, so screen readers hear about new posts when they arrive.
 */
export function NewPostsPill({ count, onShow }: NewPostsPillProps) {
  const label = plural(count, 'new post');
  return (
    <>
      <p className="visually-hidden" role="status">{count > 0 ? `${label} at the top` : ''}</p>
      {count > 0 && (
        <div className={s.newPosts}>
          <Button variant="ink" size="md" className={s.newPostsButton} onClick={onShow}>
            {label} <span aria-hidden="true">↑</span>
          </Button>
        </div>
      )}
    </>
  );
}
