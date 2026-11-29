import type { ReactNode } from 'react';
import { EmptyState } from '../../ui';

interface ListStateProps {
  isPending: boolean;
  isError: boolean;
  isEmpty: boolean;
  /** Plural noun for messages: "rides", "listings". */
  noun: string;
  emptyText: string;
  children: ReactNode;
}

/** Loading, error and empty states shared by Explore's sections. */
export function ListState({ isPending, isError, isEmpty, noun, emptyText, children }: ListStateProps) {
  if (isPending) return <EmptyState>Loading {noun}…</EmptyState>;
  if (isError) return <EmptyState>Couldn't load {noun}. Try again in a moment.</EmptyState>;
  if (isEmpty) return <EmptyState>{emptyText}</EmptyState>;
  return <>{children}</>;
}
