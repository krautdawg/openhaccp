import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { limitText } from '../../../../shared/haccp/format.ts';
import type { Equipment, LimitProfileListItem, Template } from '../../../../shared/haccp/plan.ts';
import type { Area, Site } from '../../../../shared/haccp/sites.ts';
import { api, ApiError } from '../../../lib/api.ts';

export const useProfiles = () => useQuery({ queryKey: ['plan', 'profiles'], queryFn: () => api<LimitProfileListItem[]>('/plan/limit-profiles') });
export const useEquipment = (archived = false) => useQuery({ queryKey: ['plan', 'equipment', archived], queryFn: () => api<Equipment[]>(`/plan/equipment${archived ? '?archived=true' : ''}`) });
export const useTemplates = (archived = false) => useQuery({ queryKey: ['plan', 'templates', archived], queryFn: () => api<Template[]>(`/plan/templates${archived ? '?archived=true' : ''}`) });

export const useSites = (archived = false) => useQuery({ queryKey: ['plan', 'sites', archived], queryFn: () => api<Site[]>(`/sites${archived ? '?archived=true' : ''}`) });
export const useAreas = (archived = false) => useQuery({ queryKey: ['plan', 'areas', archived], queryFn: () => api<Area[]>(`/areas${archived ? '?archived=true' : ''}`) });

/** Area colours in words: the plan never shows a colour without its name (DESIGN.md, the Word Rule). */
export const AREA_COLOR_NAME = { slate: 'Grau', blue: 'Blau', green: 'Grün', amber: 'Gelb', red: 'Rot', violet: 'Violett' } as const;

/** "Standort" and "Bereich" pickers; the site picker only appears when there is more than one site. */
export function SiteAreaPicks({ sites, areas, siteId, areaId, onSite, onArea, allSites, idPrefix }: { sites: Site[]; areas: Area[]; siteId: string | null; areaId: string | null; onSite: (id: string | null) => void; onArea: (id: string | null) => void; allSites?: boolean; idPrefix: string }) {
  const mine = areas.filter((a) => !siteId || a.siteId === siteId);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? '';
  return (
    <div className="form-row">
      {sites.length > 1 && (
        <div className="field">
          <label htmlFor={`${idPrefix}-site`}>Standort</label>
          <select id={`${idPrefix}-site`} className="select" value={siteId ?? ''} onChange={(e) => { onSite(e.target.value || null); onArea(null); }}>
            {allSites && <option value="">Alle Standorte</option>}
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${idPrefix}-area`}>Bereich</label>
        <select id={`${idPrefix}-area`} className="select" value={areaId ?? ''} onChange={(e) => onArea(e.target.value || null)} disabled={!mine.length}>
          <option value="">{mine.length ? 'ohne Bereich' : 'noch kein Bereich angelegt'}</option>
          {mine.map((a) => <option key={a.id} value={a.id}>{a.name}{!siteId && sites.length > 1 ? ` (${siteName(a.siteId)})` : ''}</option>)}
        </select>
      </div>
    </div>
  );
}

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
