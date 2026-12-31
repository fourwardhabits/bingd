import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Kind } from './quick-add';

const key = (user: string) => ['quick-add-visit', user] as const;
export type Saved = Record<Kind, number>;
const none = { movie: 0, series: 0 };

// Keep counts only while the same Settings screen sits below the picker.
// Home, onboarding and the next visit must never inherit these counts.
export function useQuickAddVisit(user: string) {
  const client = useQueryClient();
  useQuery({ queryKey: key(user), enabled: false, initialData: none });
  useEffect(() => {
    client.setQueryData(key(user), none);
    return () => client.removeQueries({ queryKey: key(user), exact: true });
  }, [client, user]);
}

export function rememberSave(
  client: QueryClient,
  user: string,
  kind: Kind,
  added: number,
): Saved {
  const previous = client.getQueryData<Saved>(key(user));
  const counts = previous ?? none;
  const saved = { ...counts, [kind]: counts[kind] + added };
  if (previous) client.setQueryData(key(user), saved);
  return saved;
}

export function clearVisit(client: QueryClient, user: string) {
  client.setQueryData<Saved>(key(user), (old) => old && none);
}
