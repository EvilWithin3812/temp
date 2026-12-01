import { useState } from 'react';
import type { Post } from '@circle/shared';
import { ActionList, Button, Sheet, useToast } from '../../ui';
import { feedErrorText } from './feedErrors';
import { useRemovePost, useSetSaved } from './hooks';
import s from './PostMenu.module.css';

const FAILED = "That didn't work. Try again.";

interface PostMenuProps {
  post: Post | null;
  onClose: () => void;
  /** Called after I delete my own post (e.g. the thread goes back to the feed). */
  onRemoved?: () => void;
}

/**
 * The ••• menu: Save / Remove from saved, and Delete post on my own posts. Deleting asks first,
 * in its own sheet (the menu closes, the confirm step keeps the post).
 */
export function PostMenu({ post, onClose, onRemoved }: PostMenuProps) {
  const setSaved = useSetSaved();
  const remove = useRemovePost();
  const toast = useToast();
  const [confirming, setConfirming] = useState<Post | null>(null);
  const closeConfirm = () => setConfirming(null);

  const toggleSaved = (target: Post) => {
    onClose();
    const saved = !target.savedByMe;
    setSaved.mutate(
      { postId: target.id, saved },
      {
        onSuccess: () => toast(saved ? 'Saved' : 'Removed from saved'),
        onError: (err) => toast(feedErrorText(err, FAILED)),
      },
    );
  };

  const askToDelete = (target: Post) => {
    onClose();
    setConfirming(target);
  };

  const confirmDelete = () => {
    if (!confirming) return;
    remove.mutate(confirming.id, {
      onSuccess: () => {
        toast('Post deleted');
        onRemoved?.();
      },
      onError: (err) => toast(feedErrorText(err, FAILED)),
      onSettled: closeConfirm,
    });
  };

  return (
    <>
      <Sheet open={post !== null} title="Post options" onClose={onClose}>
        {post && (
          <ActionList
            items={[
              { key: 'save', label: post.savedByMe ? 'Remove from saved' : 'Save', onSelect: () => toggleSaved(post) },
              ...(post.isMine ? [{ key: 'delete', label: 'Delete post', danger: true, onSelect: () => askToDelete(post) }] : []),
            ]}
          />
        )}
      </Sheet>

      <Sheet open={confirming !== null} title="Delete this post?" showTitle onClose={closeConfirm}>
        <p className={s.text}>It's gone for everyone. Replies stay.</p>
        <div className={s.actions}>
          <Button block variant="danger" onClick={confirmDelete} disabled={remove.isPending} aria-busy={remove.isPending}>
            Delete
          </Button>
          <Button block variant="secondary" onClick={closeConfirm}>Cancel</Button>
        </div>
      </Sheet>
    </>
  );
}
