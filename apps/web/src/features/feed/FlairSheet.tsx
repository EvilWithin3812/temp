import { FLAIRS } from '@circle/shared';
import { ActionList, Sheet } from '../../ui';
import type { FeedFlair } from './feedParams';

interface FlairSheetProps {
  open: boolean;
  value: FeedFlair;
  onPick: (flair: FeedFlair) => void;
  onClose: () => void;
}

export function FlairSheet({ open, value, onPick, onClose }: FlairSheetProps) {
  const options: Array<{ id: FeedFlair; label: string }> = [{ id: 'all', label: 'Everything' }, ...FLAIRS];
  return (
    <Sheet open={open} title="Flairs" showTitle onClose={onClose}>
      <ActionList items={options.map((t) => ({ key: t.id, label: t.label, selected: t.id === value, onSelect: () => onPick(t.id) }))} />
    </Sheet>
  );
}
