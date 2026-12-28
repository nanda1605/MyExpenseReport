// Categories, settings, rules, import history and users. Changing them needs a connection.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppUser, Category, ImportBatch, Rule, Settings } from '../domain/types';
import { useData } from './useData';

function useList<T>(key: string, action: string) {
  const { api, ready } = useData();
  return useQuery({ queryKey: [key], queryFn: () => api.call<T>(action), enabled: ready });
}

function useSave<Input, Result>(action: string, ...keys: string[]) {
  return useSaveWith<Input, Result>(action, keys);
}

function useSaveWith<Input, Result>(action: string, keys: string[], meta?: { ownerOnly: boolean }, scope?: { id: string }) {
  const { api } = useData();
  const client = useQueryClient();
  return useMutation({
    mutationKey: [action],
    meta,
    scope,
    mutationFn: (input: Input) => api.call<Result>(action, input),
    // Also after a failure: a lost reply does not mean nothing was saved.
    onSettled: () => Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] }))),
  });
}

export const useCategories = () => useList<Category[]>('categories', 'listCategories');
export const useSaveCategory = () =>
  useSave<Partial<Category> & { id: string }, Category>('saveCategory', 'categories');

// All in one request, so a move cannot be half saved.
export const useReorderCategories = () => useSave<{ ids: string[] }, Category[]>('reorderCategories', 'categories');

export const useSettings = () => useList<Settings>('settings', 'getSettings');
export const useSaveSettings = () => useSave<Partial<Settings>, Settings>('saveSettings', 'settings', 'balance');

// The server adds the one bank to what it holds, so nobody else's is overwritten.
// One at a time, also across visits to the screen, so that an older save cannot arrive last.
export const useSaveImportProfile = () =>
  useSaveWith<{ bank: string; profile: object }, Settings>('saveImportProfile', ['settings'], undefined, {
    id: 'saveImportProfile',
  });

export const useRules = () => useList<Rule[]>('rules', 'listRules');
export const useSaveRule = () => useSave<Partial<Rule>, Rule>('saveRule', 'rules');
// All in one request, so a move cannot be half saved.
export const useReorderRules = () => useSave<{ ids: string[] }, Rule[]>('reorderRules', 'rules');
export const useDeleteRule = () => useSave<{ id: string }, Rule>('deleteRule', 'rules');

export const useImports = () => useList<ImportBatch[]>('imports', 'listImports');

// Names and colours, for every user. A member gets the active people only.
export const useMembers = () => useList<Pick<AppUser, 'email' | 'displayName' | 'color'>[]>('members', 'listUsers');

// For the owner's screen. Null once the server no longer counts this account as an owner.
export const useUsers = () => useList<AppUser[] | null>('users', 'listAllUsers');

type UserInput = Partial<AppUser> & { email: string };
// FORBIDDEN from these means "not an owner", not "may not use the app".
const useOwnerSave = (action: string) => useSaveWith<UserInput, AppUser>(action, ['users', 'members'], { ownerOnly: true });
export const useAddUser = () => useOwnerSave('addUser');
export const useSaveUser = () => useOwnerSave('saveUser');
