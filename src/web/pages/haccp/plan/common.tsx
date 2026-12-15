import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { limitText } from '../../../../shared/haccp/format.ts';
import type { Equipment, LimitProfileListItem, Template } from '../../../../shared/haccp/plan.ts';
import { api, ApiError } from '../../../lib/api.ts';

export const useProfiles = () => useQuery({ queryKey: ['plan', 'profiles'], queryFn: () => api<LimitProfileListItem[]>('/plan/limit-profiles') });
export const useEquipment = (archived = false) => useQuery({ queryKey: ['plan', 'equipment', archived], queryFn: () => api<Equipment[]>(`/plan/equipment${archived ? '?archived=true' : ''}`) });
export const useTemplates = (archived = false) => useQuery({ queryKey: ['plan', 'templates', archived], queryFn: () => api<Template[]>(`/plan/templates${archived ? '?archived=true' : ''}`) });

/** "höchstens 7 °C" for a profile. */
export const profileLimit = (p: Pick<LimitProfileListItem, 'min' | 'max'>) => limitText({ min: p.min, max: p.max, unit: '°C' });

/** The legal basis with its source as a link; every limit the app shows carries one. */
export function Basis({ basis, sourceUrl }: { basis: string; sourceUrl: string }) {
  return (
    <span className="plan-basis">
      {basis}{' '}
      <a href={sourceUrl} target="_blank" rel="noreferrer">Quelle<ExternalLink size={14} aria-hidden /></a>
    </span>
  );
}

/** A timestamp as the local day, "15.12.2026". */
export const dateDe = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** German decimals: "7,5" and "-18" both parse; empty is undefined. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.').replace('−', '-');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
export const numText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));

/** The problem as one sentence, plus field errors when the server named them. */
export function ProblemNote({ error, labels = {} }: { error: unknown; labels?: Record<string, string> }) {
  if (!error) return null;
  const p = error instanceof ApiError ? error.problem : { title: 'Das hat nicht geklappt.', detail: String(error), errors: undefined };
  return (
    <div className="alert alert-error" role="alert">
      <strong>{p.title}</strong>
      {p.detail && <> {p.detail}</>}
      {p.errors && (
        <ul className="plan-errors">
          {p.errors.map((e, i) => <li key={i}>{labels[e.field] ?? e.field}: {e.message}</li>)}
        </ul>
      )}
    </div>
  );
}
