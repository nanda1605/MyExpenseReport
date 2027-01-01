// Shares and their trades. Changing them needs a connection; what was loaded last is shown without.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Security, SharesData, Trade } from '../domain/shares';
import { useData } from './useData';

export function useShares() {
  const { api, ready } = useData();
  return useQuery({ queryKey: ['shares'], queryFn: () => api.call<SharesData>('listShares'), enabled: ready });
}

function useShareWrite<Input>(action: string) {
  const { api } = useData();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => api.call(action, input),
    // Also after a failure: a lost reply does not mean nothing was saved.
    onSettled: () => client.invalidateQueries({ queryKey: ['shares'] }),
  });
}

export const useSaveSecurity = () => useShareWrite<Omit<Security, 'quote'>>('saveSecurity');
export const useSaveTrade = () => useShareWrite<Omit<Trade, 'createdAt'>>('saveTrade');
export const useDeleteTrade = () => useShareWrite<{ id: string }>('deleteTrade');
