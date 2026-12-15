import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Languages, MapPin, Tablet } from 'lucide-react';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { LANG_NAME, LANGS, type Lang } from '../../../../shared/haccp/i18n.ts';
import type { Site, StationProfile } from '../../../../shared/haccp/sites.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ProblemNote } from '../plan/common.tsx';
import '../../../components/kit/kit.css';
import '../plan/plan.css';

interface Station { userId: string; name: string; email: string; status: string; profile: StationProfile | null }

/** Einstellungen → Stationen: each shared tablet bound to a site, with the languages its team captures in. */
export function StationsSettingsPage({ me }: { me: Me }) {
  useTitle('Stationen');
  const canWrite = me.permissions.settings === 'write';
  const list = useQuery({ queryKey: ['stations'], queryFn: () => api<Station[]>('/stations') });
  // Sites are plan data; a reader without plan access sees ids resolved to "Standort" only.
  const sites = useQuery({ queryKey: ['plan', 'sites', false], queryFn: () => api<Site[]>('/sites'), enabled: me.permissions.plan !== 'none' });
  const fallback = sites.data?.find((s) => s.isDefault);

  return (
    <section aria-labelledby="stations-h" className="plan-stack-tight">
      <h2 id="stations-h">Stationen</h2>
      <p className="plan-lede">Eine Station ist ein Zugang für ein gemeinsames Tablet an der Wand. Sie sieht nur die Kontrollen ihres Standorts, und das Team kann dort in seiner Sprache erfassen. Plan, Protokoll und PDF bleiben deutsch.</p>
      <ProblemNote error={list.error} />
      {list.data?.length === 0 ? (
        <EmptyState icon={Tablet} title="Noch keine Station." action={canWrite ? <Link className="btn btn-primary" to="/einstellungen/zugaenge">Zu den Zugängen</Link> : undefined}>
          Leg unter Zugänge einen Zugang mit der Rolle „Station“ an. Danach stellst Du hier Standort und Sprachen ein.
        </EmptyState>
      ) : (
        <ul className="plan-list" aria-label="Stationen">
          {list.data?.map((s) => <li key={s.userId}><StationRow s={s} sites={sites.data ?? []} fallback={fallback} canWrite={canWrite} /></li>)}
        </ul>
      )}
    </section>
  );
}

function StationRow({ s, sites, fallback, canWrite }: { s: Station; sites: Site[]; fallback?: Site; canWrite: boolean }) {
  const [editing, setEditing] = useState(false);
  const siteName = s.profile ? (sites.find((x) => x.id === s.profile!.siteId)?.name ?? 'Standort') : `${fallback?.name ?? 'Standard-Standort'} (Standard)`;
  const langs = s.profile?.languages ?? ['de'];
  const start = s.profile?.defaultLanguage ?? 'de';
  return (
    <div className="plan-row-static plan-station">
      <div className="plan-row-main">
        <span className="plan-row-title">{s.name}{s.status === 'disabled' ? ' (gesperrt)' : ''}</span>
        <span className="plan-row-meta plan-lock"><MapPin size={14} aria-hidden />{siteName}</span>
        <span className="plan-row-meta plan-lock"><Languages size={14} aria-hidden />{langs.map((l) => LANG_NAME[l as Lang]).join(', ')} · startet auf {LANG_NAME[start as Lang]}</span>
        {editing && <StationForm s={s} sites={sites} fallback={fallback} onDone={() => setEditing(false)} />}
      </div>
      {canWrite && !editing && <button className="btn" onClick={() => setEditing(true)} aria-label={`${s.name} einstellen`}>Einstellen</button>}
    </div>
  );
}

function StationForm({ s, sites, fallback, onDone }: { s: Station; sites: Site[]; fallback?: Site; onDone: () => void }) {
  const qc = useQueryClient();
  const [siteId, setSiteId] = useState(s.profile?.siteId ?? fallback?.id ?? sites[0]?.id ?? '');
  const [languages, setLanguages] = useState<Lang[]>(s.profile?.languages ?? ['de']);
  const [start, setStart] = useState<Lang>(s.profile?.defaultLanguage ?? 'de');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const toggle = (l: Lang, on: boolean) => {
    const next = on ? LANGS.filter((x) => x === l || languages.includes(x)) : languages.filter((x) => x !== l);
    setLanguages(next);
    if (!next.includes(start) && next[0]) setStart(next[0]);
  };

  async function save(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api(`/stations/${s.userId}`, { method: 'PUT', body: { siteId, defaultLanguage: start, languages } });
      await qc.invalidateQueries({ queryKey: ['stations'] });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="plan-form plan-panel" onSubmit={save} noValidate aria-label={`Station ${s.name} einstellen`}>
      <ProblemNote error={error} labels={{ siteId: 'Standort', defaultLanguage: 'Startsprache', languages: 'Sprachen' }} />
      {sites.length > 1 && (
        <div className="field">
          <label htmlFor={`st-site-${s.userId}`}>Standort</label>
          <select id={`st-site-${s.userId}`} className="select" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            {sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <span className="hint">Die Station zeigt nur Geräte und Kontrollen dieses Standorts und bietet keinen Wechsel an.</span>
        </div>
      )}
      <fieldset className="plan-checks">
        <legend>Sprachen zur Auswahl</legend>
        {LANGS.map((l) => (
          <label key={l} className="check">
            <input type="checkbox" checked={languages.includes(l)} disabled={languages.length === 1 && languages.includes(l)} onChange={(e) => toggle(l, e.target.checked)} />
            <span lang={l} dir={l === 'ar' ? 'rtl' : 'ltr'}>{LANG_NAME[l]}</span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`st-start-${s.userId}`}>Startsprache</label>
        <select id={`st-start-${s.userId}`} className="select" value={start} onChange={(e) => setStart(e.target.value as Lang)}>
          {languages.map((l) => <option key={l} value={l}>{LANG_NAME[l]}</option>)}
        </select>
        <span className="hint">Jede Person kann bei der Erfassung umschalten; nach einer Minute springt die Station zurück.</span>
      </div>
      <div className="plan-form-foot">
        <button className="btn btn-primary btn-block" disabled={busy || !siteId}>Speichern</button>
        <button type="button" className="btn btn-ghost" onClick={onDone}>Abbrechen</button>
      </div>
    </form>
  );
}
