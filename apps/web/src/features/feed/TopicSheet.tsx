import { TOPICS } from '@circle/shared';
import { ActionList, Sheet } from '../../ui';
import type { FeedTopic } from './feedParams';

interface TopicSheetProps {
  open: boolean;
  value: FeedTopic;
  onPick: (topic: FeedTopic) => void;
  onClose: () => void;
}

export function TopicSheet({ open, value, onPick, onClose }: TopicSheetProps) {
  const options: Array<{ id: FeedTopic; label: string }> = [{ id: 'all', label: 'Everything' }, ...TOPICS];
  return (
    <Sheet open={open} title="Topics" showTitle onClose={onClose}>
      <ActionList items={options.map((t) => ({ key: t.id, label: t.label, selected: t.id === value, onSelect: () => onPick(t.id) }))} />
    </Sheet>
  );
}
