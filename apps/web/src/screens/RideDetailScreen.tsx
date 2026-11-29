import { useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api';
import { EmptyState, IconButton, Screen, TopBar } from '../ui';
import { useRide } from '../features/explore/hooks';
import { RideDetail } from '../features/explore/RideDetail';

/** `/rides/:rideId`: one ride, opened from an Explore card or right after posting it. */
export function RideDetailScreen() {
  const { rideId = '' } = useParams();
  const ride = useRide(rideId);
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from a shared link there's nothing to go back to, so fall back to Explore → Rides.
  const back = () => (location.key === 'default' ? navigate('/explore/rides') : navigate(-1));

  return (
    <Screen nav={false}>
      <TopBar left={<IconButton icon="back" label="Back" tone="card" onClick={back} />} />
      {ride.isPending ? (
        <EmptyState>Loading ride…</EmptyState>
      ) : ride.isError ? (
        <EmptyState>
          {ride.error instanceof ApiError && ride.error.code === 'not_found' ? 'This ride is gone.' : "Couldn't load this ride."}
        </EmptyState>
      ) : (
        <RideDetail ride={ride.data} />
      )}
    </Screen>
  );
}
