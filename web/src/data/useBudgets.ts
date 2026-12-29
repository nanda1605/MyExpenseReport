// Budgets. Reading works from the cache; changing needs a connection.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Budget } from '../domain/types';
import { useData } from './useData';

export function useBudgets() {
  const { api, ready } = useData();
  return useQuery({ queryKey: ['budgets'], queryFn: () => api.call<Budget[]>('getBudgets'), enabled: ready });
}

export function useSaveBudget() {
  const { api } = useData();
  const client = useQueryClient();
  return useMutation({
    mutationKey: ['saveBudget'],
    mutationFn: (budget: Budget) => api.call<Budget>('saveBudget', budget),
    // Also after a failure: a lost reply does not mean nothing was saved.
    onSettled: () => client.invalidateQueries({ queryKey: ['budgets'] }),
  });
}
