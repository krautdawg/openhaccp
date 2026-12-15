import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { basisText, limitText } from '../../../../shared/haccp/format.ts';
import type { Equipment, LimitProfileListItem, Template } from '../../../../shared/haccp/plan.ts';
import type { Area, Site } from '../../../../shared/haccp/sites.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import type { UiLang } from '../../../../shared/lang.ts';

export const useProfiles = () => useQuery({ queryKey: ['plan', 'profiles'], queryFn: () => api<LimitProfileListItem[]>('/plan/limit-profiles') });
export const useEquipment = (archived = false) => useQuery({ queryKey: ['plan', 'equipment', archived], queryFn: () => api<Equipment[]>(`/plan/equipment${archived ? '?archived=true' : ''}`) });
export const useTemplates = (archived = false) => useQuery({ queryKey: ['plan', 'templates', archived], queryFn: () => api<Template[]>(`/plan/templates${archived ? '?archived=true' : ''}`) });

export const useSites = (archived = false) => useQuery({ queryKey: ['plan', 'sites', archived], queryFn: () => api<Site[]>(`/sites${archived ? '?archived=true' : ''}`) });
export const useAreas = (archived = false) => useQuery({ queryKey: ['plan', 'areas', archived], queryFn: () => api<Area[]>(`/areas${archived ? '?archived=true' : ''}`) });

/** Area colours in words: the plan never shows a colour without its name (DESIGN.md, the Word Rule). */
export const AREA_COLOR_NAME = { slate: 'haccp.color.slate', blue: 'haccp.color.blue', green: 'haccp.color.green', amber: 'haccp.color.amber', red: 'haccp.color.red', violet: 'haccp.color.violet' } as const;

/** "Standort" and "Bereich" pickers; the site picker only appears when there is more than one site. */
export function SiteAreaPicks({ sites, areas, siteId, areaId, onSite, onArea, allSites, idPrefix }: { sites: Site[]; areas: Area[]; siteId: string | null; areaId: string | null; onSite: (id: string | null) => void; onArea: (id: string | null) => void; allSites?: boolean; idPrefix: string }) {
  const tx = useText();
  const mine = areas.filter((a) => !siteId || a.siteId === siteId);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? '';
  return (
    <div className="form-row">
      {sites.length > 1 && (
        <div className="field">
          <label htmlFor={`${idPrefix}-site`}>{tx('haccp.common.site')}</label>
          <select id={`${idPrefix}-site`} className="select" value={siteId ?? ''} onChange={(e) => { onSite(e.target.value || null); onArea(null); }}>
            {allSites && <option value="">{tx('haccp.common.allSites')}</option>}
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${idPrefix}-area`}>{tx('haccp.common.area')}</label>
        <select id={`${idPrefix}-area`} className="select" value={areaId ?? ''} onChange={(e) => onArea(e.target.value || null)} disabled={!mine.length}>
          <option value="">{tx(mine.length ? 'haccp.common.noArea' : 'haccp.common.noAreaYet')}</option>
          {mine.map((a) => <option key={a.id} value={a.id}>{a.name}{!siteId && sites.length > 1 ? ` (${siteName(a.siteId)})` : ''}</option>)}
        </select>
      </div>
    </div>
  );
}

/** "höchstens 7 °C" for a profile. */
export const profileLimit = (p: Pick<LimitProfileListItem, 'min' | 'max'>, lang: UiLang = 'de') => limitText({ min: p.min, max: p.max, unit: '°C' }, lang);

/** The legal basis with its source as a link; every limit the app shows carries one. */
export function Basis({ basis, sourceUrl }: { basis: string; sourceUrl: string }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <span className="plan-basis">
      {basisText(basis, lang)}{' '}
      <a href={sourceUrl} target="_blank" rel="noreferrer">{tx('haccp.common.source')}<ExternalLink size={14} aria-hidden /></a>
    </span>
  );
}

/** A timestamp as the local day, "15.12.2026" ("15/12/2026" in English). */
export const dateDe = (iso: string, lang: UiLang = 'de') => new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** German decimals: "7,5" and "-18" both parse; empty is undefined. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.').replace('−', '-');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
export const numText = (n: number | null | undefined, lang: UiLang = 'de') => (n === null || n === undefined ? '' : lang === 'en' ? String(n) : String(n).replace('.', ','));

/** The problem as one sentence, plus field errors when the server named them. */
export function ProblemNote({ error, labels = {} }: { error: unknown; labels?: Record<string, string> }) {
  const tx = useText();
  if (!error) return null;
  const p = error instanceof ApiError ? error.problem : { title: tx('haccp.common.failed'), detail: String(error), errors: undefined };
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
