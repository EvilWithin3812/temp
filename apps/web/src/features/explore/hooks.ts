import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateListingInput, CreateLostItemInput, CreateMatchInput, CreateRideInput } from '@circle/shared';
import { useApi } from '../../api';
import { qk } from '../queryKeys';

export function useRides() {
  const api = useApi();
  return useQuery({ queryKey: qk.rides, queryFn: () => api.rides.list() });
}

export function useRide(rideId: string) {
  const api = useApi();
  return useQuery({ queryKey: qk.ride(rideId), queryFn: () => api.rides.get(rideId) });
}

export function useJoinRide() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rideId: string) => api.rides.join(rideId),
    onSuccess: ({ ride }) => {
      qc.setQueryData(qk.ride(ride.id), ride);
      void qc.invalidateQueries({ queryKey: qk.rides });
      void qc.invalidateQueries({ queryKey: qk.plans });
    },
  });
}

export function useCreateRide() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRideInput) => api.rides.create(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.rides });
      void qc.invalidateQueries({ queryKey: qk.plans });
    },
  });
}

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

export function useMatches() {
  const api = useApi();
  return useQuery({ queryKey: qk.matches, queryFn: () => api.sports.list() });
}

export function useJoinMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (matchId: string) => api.sports.join(matchId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.matches });
      void qc.invalidateQueries({ queryKey: qk.plans });
    },
  });
}

export function useCreateMatch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateMatchInput) => api.sports.create(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.matches });
      void qc.invalidateQueries({ queryKey: qk.plans });
    },
  });
}

export function useLostItems() {
  const api = useApi();
  return useQuery({ queryKey: qk.lost, queryFn: () => api.lostFound.list() });
}

export function useCreateLostItem() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLostItemInput) => api.lostFound.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.lost }),
  });
}
