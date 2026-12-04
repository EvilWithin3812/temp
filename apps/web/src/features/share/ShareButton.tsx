import { IconButton } from '../../ui';
import { useShareLink, type ShareTarget } from './shareLink';

/**
 * The top bar's Share button on a ride, game or Lost & Found page (next to Back, same look).
 * Nothing when there's nothing to share (`target` null: cancelled, sold, resolved…).
 */
export function ShareButton({ label, target }: { label: string; target: ShareTarget | null }) {
  const share = useShareLink();
  if (!target) return null;
  return <IconButton icon="share" label={label} tone="card" onClick={() => void share(target)} />;
}
