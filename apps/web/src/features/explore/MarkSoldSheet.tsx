import type { Listing } from '@circle/shared';
import { Button, Sheet, useToast } from '../../ui';
import { useMarkSold } from './hooks';
import s from './Explore.module.css';

/** Confirm step for Listing: active → sold. Only the seller sees it (their own active listing). */
export function MarkSoldSheet({ listing, onClose }: { listing: Listing | null; onClose: () => void }) {
  const markSold = useMarkSold();
  const toast = useToast();
  if (!listing) return null;

  const confirm = async () => {
    try {
      await markSold.mutateAsync(listing.id);
      toast('Marked as sold');
    } catch {
      toast("Couldn't mark it sold. Try again in a moment.");
    }
    onClose();
  };

  return (
    <Sheet open title="Mark as sold?" showTitle onClose={onClose}>
      <p className={s.sheetText}>
        <strong>{listing.title}</strong> will show as SOLD to buyers for 3 days, then it's removed from Buy &amp; Sell.
        Your messages with buyers stay open.
      </p>
      <div className={s.sheetActions}>
        <Button block onClick={confirm} disabled={markSold.isPending} aria-busy={markSold.isPending}>Mark as sold</Button>
        <Button block variant="secondary" onClick={onClose}>Not yet</Button>
      </div>
    </Sheet>
  );
}
