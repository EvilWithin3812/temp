import { useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api';
import { EmptyState, IconButton, Screen, TopBar } from '../ui';
import { ShareButton } from '../features/share/ShareButton';
import { gameShare } from '../features/share/targets';
import { MatchDetail } from '../features/explore/MatchDetail';
import { useMatch } from '../features/sports/hooks';

/** `/games/:matchId`: one game, opened from a Sports card, Plans or a link. */
export function MatchDetailScreen() {
  const { matchId = '' } = useParams();
  const match = useMatch(matchId);
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from a shared link there's nothing to go back to, so fall back to Explore → Sports.
  const back = () => (location.key === 'default' ? navigate('/explore/sports') : navigate(-1));

  return (
    <Screen nav={false}>
      <TopBar
        left={<IconButton icon="back" label="Back" tone="card" onClick={back} />}
        right={match.data && <ShareButton label="Share game" target={gameShare(match.data)} />}
      />
      {match.isPending ? (
        <EmptyState>Loading game…</EmptyState>
      ) : match.isError ? (
        <EmptyState>
          {match.error instanceof ApiError && match.error.code === 'not_found' ? 'This game is gone.' : "Couldn't load this game."}
        </EmptyState>
      ) : (
        <MatchDetail match={match.data} />
      )}
    </Screen>
  );
}
