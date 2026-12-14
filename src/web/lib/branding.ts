import { useQuery } from '@tanstack/react-query';
import { api } from './api.ts';

/** The organisation's name; public, so the sign-in pages have it before anyone signs in. Look and product name come from shared/brand.ts. */
export function useBranding() {
  return useQuery({ queryKey: ['branding'], queryFn: () => api<{ name: string | null }>('/public/branding').catch(() => ({ name: null })), staleTime: 5 * 60_000, retry: false }).data;
}
