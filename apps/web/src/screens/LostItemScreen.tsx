import { useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api';
import { EmptyState, IconButton, Screen, TopBar } from '../ui';
import { ShareButton } from '../features/share/ShareButton';
import { lostShare } from '../features/share/targets';
import { useLostItem } from '../features/lostfound/hooks';
import { LostItemDetail } from '../features/lostfound/LostItemDetail';

/** `/lost/:itemId`: one Lost & Found post, opened from Explore or right after posting it. */
export function LostItemScreen() {
  const { itemId = '' } = useParams();
  const item = useLostItem(itemId);
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from a shared link there's nothing to go back to, so fall back to Explore → Lost & Found.
  // Opened straight from a shared link there's nothing to go back to, so Back goes home.
  const back = () => (location.key === 'default' ? navigate('/', { replace: true }) : navigate(-1));

  return (
    <Screen nav={false}>
      <TopBar
        left={<IconButton icon="back" label="Back" tone="card" onClick={back} />}
        right={item.data && <ShareButton label="Share item" target={lostShare(item.data)} />}
      />
      {item.isPending ? (
        <EmptyState>Loading post…</EmptyState>
      ) : item.isError ? (
        <EmptyState>
          {item.error instanceof ApiError && item.error.code === 'not_found' ? 'This post is gone.' : "Couldn't load this post."}
        </EmptyState>
      ) : (
        <LostItemDetail item={item.data} />
      )}
    </Screen>
  );
}
