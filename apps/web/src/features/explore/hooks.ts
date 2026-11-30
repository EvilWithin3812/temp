import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CreateListingInput } from '@circle/shared';
import { useApi } from '../../api';
import { qk } from '../queryKeys';

export function useListings() {
  const api = useApi();
  return useQuery({ queryKey: qk.listings, queryFn: () => api.market.list() });
}

export function useCreateListing() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateListingInput) => api.market.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.listings }),
  });
}

/** Seller only: active → sold. The listing shows SOLD for 3 days, then leaves Buy & Sell. */
export function useMarkSold() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (listingId: string) => api.market.markSold(listingId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.listings });
      void qc.invalidateQueries({ queryKey: qk.conversations }); // DMs show the listing's SOLD state
    },
  });
}

/** Opens (or reuses) the private DM with the seller, then shows it. */
export function useMessageSeller() {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (listingId: string) => api.market.messageSeller(listingId),
    onSuccess: ({ conversationId }) => {
      void qc.invalidateQueries({ queryKey: qk.conversations });
      navigate(`/messages/${conversationId}`);
    },
  });
}

export { useCreateLostItem, useLostItems } from '../lostfound/hooks';
