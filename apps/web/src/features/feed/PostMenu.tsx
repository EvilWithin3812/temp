import type { Post } from '@circle/shared';
import type { PostAction } from '../../api';
import { ActionList, Sheet, useToast } from '../../ui';
import { usePostAction } from './hooks';

const TOASTS: Record<PostAction, string> = {
  save: 'Saved',
  show_less: "You'll see less like this",
  block: 'Blocked. Undo in You › Privacy.',
  report: "Reported. Moderators won't see who posted it.",
};

interface PostMenuProps {
  post: Post | null;
  onClose: () => void;
  /** Called after an action that removes the post from your feed (everything but Save). */
  onRemoved?: (action: PostAction) => void;
}

/** The ••• menu: Save, Show less, Block, Report. Blocking is silent; reports carry no identity. */
export function PostMenu({ post, onClose, onRemoved }: PostMenuProps) {
  const act = usePostAction();
  const toast = useToast();

  const run = (action: PostAction) => {
    if (!post) return;
    onClose();
    act.mutate(
      { postId: post.id, action },
      {
        onSuccess: () => {
          toast(TOASTS[action]);
          if (action !== 'save') onRemoved?.(action);
        },
        onError: () => toast("That didn't work. Try again."),
      },
    );
  };

  return (
    <Sheet open={post !== null} title="Post options" onClose={onClose}>
      <ActionList
        items={[
          { key: 'save', label: 'Save for later', onSelect: () => run('save') },
          { key: 'less', label: 'Show me less of this', onSelect: () => run('show_less') },
          { key: 'block', label: 'Block author', hint: "They won't know. You still won't see who they are.", onSelect: () => run('block') },
          { key: 'report', label: 'Report', danger: true, onSelect: () => run('report') },
        ]}
      />
    </Sheet>
  );
}
