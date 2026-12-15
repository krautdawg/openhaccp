import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BUSINESS_TYPE } from '../../../../shared/haccp/labels.ts';
import type { HaccpSettings } from '../../../../shared/haccp/plan.ts';
import { api } from '../../../lib/api.ts';
import { Basis, ProblemNote, useSites } from './common.tsx';

const GRACE = [15, 30, 60, 120, 240];

/** Einstellungen: when an entry counts as "nachgetragen", and whether allergens are told orally. */
export function SettingsPage({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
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
      {saved && <p className="alert alert-ok" role="status">Gespeichert.</p>}
      <fieldset disabled={!canWrite} className="plan-fieldset">
        <div className="field">
          <label htmlFor="st-grace">Als „nachgetragen“ markieren nach</label>
          <select id="st-grace" name="grace" className="select" defaultValue={s.data.lateGraceMinutes}>
            {grace.map((m) => <option key={m} value={m}>{m < 60 ? `${m} Minuten` : m === 60 ? '1 Stunde' : `${m / 60} Stunden`}</option>)}
          </select>
          <span className="hint">Liegt zwischen Messen und Speichern mehr Zeit, steht der Eintrag im Protokoll als „nachgetragen“. Eine Kontrolle nach Ende ihres Zeitfensters gilt immer als nachgetragen.</span>
        </div>
        {(sites.data?.length ?? 0) > 1 && (
          <div className="field">
            <label htmlFor="st-site">Standard-Standort</label>
            <select id="st-site" name="site" className="select" defaultValue={s.data.defaultSiteId ?? ''}>
              {sites.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <span className="hint">Hier landen neue Geräte, wenn Du nichts anderes wählst, und hier arbeiten Stationen ohne eigenen Standort.</span>
          </div>
        )}
        <label className="check plan-check-block">
          <input type="checkbox" name="oral" defaultChecked={s.data.oralAllergenNotice} />
          <span>
            Gäste bekommen Allergen-Infos mündlich
            <span className="hint">Dann muss ein gut sichtbarer Hinweis sagen, dass Ihr auf Nachfrage Auskunft gebt, und die schriftliche Allergenliste muss im Betrieb bereitliegen. <Basis basis="LMIDV § 4" sourceUrl="https://www.gesetze-im-internet.de/lmidv/__4.html" /></span>
          </span>
        </label>
      </fieldset>
      {s.data.businessType && <p className="plan-row-meta">Betriebsart: {BUSINESS_TYPE[s.data.businessType]}</p>}
      {canWrite && <button className="btn btn-primary btn-block" disabled={busy}>Speichern</button>}
    </form>
  );
}
