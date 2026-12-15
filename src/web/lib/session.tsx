import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me } from '../../shared/auth.ts';
import { api, ApiError } from './api.ts';
import { offlineMe } from '../offline/index.ts';

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me>('/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.problem.status === 401) return null;
        // Installed app opened without network: start from the account stored with the offline bundle.
        if (e instanceof ApiError && e.problem.type === 'network') {
          const me = await offlineMe();
          if (me) return me;
        }
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

export function useInstanceConfig() {
  return useQuery({ queryKey: ['config'], queryFn: () => api<{ demo: boolean; demoLogins: { role: string; hint: string; email: string; password: string }[] | null; demoResetHours: number | null; language: 'de' | 'en'; languages: ('de' | 'en')[]; operator: { line: string; imprintUrl: string; privacyUrl: string; sourceUrl: string; sourceArchiveUrl: string; contactUrl: string } }>('/config'), staleTime: Infinity });
}

export function useSetMe() {
  const qc = useQueryClient();
  return (me: Me | null) => qc.setQueryData(['me'], me);
}
