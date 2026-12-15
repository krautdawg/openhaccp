import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { label } from '../../../../shared/haccp/labels.ts';
import type { HaccpSettings } from '../../../../shared/haccp/plan.ts';
import { api } from '../../../lib/api.ts';
import { Basis, ProblemNote, useSites } from './common.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';


const GRACE = [15, 30, 60, 120, 240];

/** Einstellungen: when an entry counts as "nachgetragen", and whether allergens are told orally. */
export function SettingsPage({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const s = useQuery({ queryKey: ['plan', 'settings'], queryFn: () => api<HaccpSettings>('/plan/settings') });
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const sites = useSites();
  if (!s.data) return null;
  const grace = GRACE.includes(s.data.lateGraceMinutes) ? GRACE : [...GRACE, s.data.lateGraceMinutes].sort((a, b) => a - b);

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      qc.setQueryData(['plan', 'settings'], await api<HaccpSettings>('/plan/settings', { method: 'PATCH', body: { lateGraceMinutes: Number(f.get('grace')), oralAllergenNotice: f.get('oral') === 'on', ...(f.get('site') ? { defaultSiteId: String(f.get('site')) } : {}) }, ifMatch: s.data!.version }));
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form key={s.data.version} className="plan-form plan-narrow" onSubmit={save} noValidate>
      <ProblemNote error={error} />
      {saved && <p className="alert alert-ok" role="status">{tx('haccp.common.saved')}</p>}
      <fieldset disabled={!canWrite} className="plan-fieldset">
        <div className="field">
          <label htmlFor="st-grace">{tx('haccp.settings.grace')}</label>
          <select id="st-grace" name="grace" className="select" defaultValue={s.data.lateGraceMinutes}>
            {grace.map((m) => <option key={m} value={m}>{m < 60 ? tx('haccp.settings.minutes', { n: m }) : m === 60 ? tx('haccp.settings.hour') : tx('haccp.settings.hours', { n: m / 60 })}</option>)}
          </select>
          <span className="hint">{tx('haccp.settings.graceHint')}</span>
        </div>
        {(sites.data?.length ?? 0) > 1 && (
          <div className="field">
            <label htmlFor="st-site">{tx('haccp.settings.defaultSite')}</label>
            <select id="st-site" name="site" className="select" defaultValue={s.data.defaultSiteId ?? ''}>
              {sites.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <span className="hint">{tx('haccp.settings.defaultSiteHint')}</span>
          </div>
        )}
        <label className="check plan-check-block">
          <input type="checkbox" name="oral" defaultChecked={s.data.oralAllergenNotice} />
          <span>
            {tx('haccp.settings.oral')}
            <span className="hint">{tx('haccp.settings.oralHint')} <Basis basis="LMIDV § 4" sourceUrl="https://www.gesetze-im-internet.de/lmidv/__4.html" /></span>
          </span>
        </label>
      </fieldset>
      {s.data.businessType && <p className="plan-row-meta">{tx('haccp.settings.businessType', { type: label(lang, 'BUSINESS_TYPE', s.data.businessType) })}</p>}
      {canWrite && <button className="btn btn-primary btn-block" disabled={busy}>{tx('haccp.common.save')}</button>}
    </form>
  );
}
