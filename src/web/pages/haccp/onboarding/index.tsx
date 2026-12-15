import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink, Plus, Trash2 } from 'lucide-react';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { BUSINESS_TYPE, EQUIPMENT_KIND, EQUIPMENT_KINDS, KITCHEN_ROLE, WEEKDAY, type BusinessType, type EquipmentKind, type KitchenRoleKey } from '../../../../shared/haccp/labels.ts';
import type { onboardingStatus, packDetail, packInstallResult, packList } from '../../../../shared/haccp/packs.ts';
import { BigAction } from '../../../components/kit/index.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import './onboarding.css';

type Status = z.infer<typeof onboardingStatus>;
type PackSummary = z.infer<typeof packList>[number];
type PackDetail = z.infer<typeof packDetail>;
type InstallResult = z.infer<typeof packInstallResult>;
type Unit = { id: string; on: boolean; name: string; kind: EquipmentKind; limitProfileKey?: string };

const STEPS = ['Betrieb', 'Geräte', 'Ruhetage', 'Team', 'Fertig'] as const;
type Step = 0 | 1 | 2 | 3 | 4;

/** The limit an added unit is judged against until the owner changes it in the plan. */
const DEFAULT_PROFILE: Partial<Record<EquipmentKind, string>> = { fridge: 'chilled', cold_room: 'chilled', display_cabinet: 'chilled', freezer: 'frozen', freezer_cabinet: 'frozen_cabinet' };
const PROFILE_TEXT: Record<string, string> = {
  chilled: 'höchstens 7 °C',
  meat: 'Fleisch, höchstens 7 °C',
  poultry: 'Geflügel, höchstens 4 °C',
  meat_preparation: 'Fleischzubereitungen, höchstens 4 °C',
  offal: 'Innereien, höchstens 3 °C',
  mince: 'Hackfleisch, höchstens 2 °C',
  frozen: 'höchstens −18 °C',
  frozen_cabinet: 'Truhe im Verkauf, höchstens −15 °C',
};

const message = (err: unknown) => (err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : 'Das hat nicht geklappt. Bitte versuch es noch einmal.');

/** Onboarding wizard (`/einrichtung`): business type, equipment, closed days, team, then Heute. Can be left and resumed. */
export function OnboardingPage({ me }: { me: Me }) {
  useTitle('Einrichtung');
  const canWrite = me.permissions.plan === 'write';
  const status = useQuery({ queryKey: ['onboarding'], queryFn: () => api<Status>('/onboarding'), enabled: canWrite });
  const packs = useQuery({ queryKey: ['packs'], queryFn: () => api<PackSummary[]>('/packs'), enabled: canWrite });
  const [step, setStep] = useState<Step | null>(null);
  const [type, setType] = useState<BusinessType | null>(null);

  // Resume where the data says the owner stopped.
  useEffect(() => {
    if (!status.data || step !== null) return;
    const s = status.data;
    setType(s.businessType);
    setStep(!s.steps.businessType ? 0 : !s.steps.equipment ? 1 : 2);
  }, [status.data, step]);

  if (!canWrite) {
    return (
      <div className="page onb">
        <PageHead title="Einrichtung" />
        <p>Die Einrichtung macht die Inhaberin oder die Küchenleitung. Frag sie, wenn auf Heute noch nichts steht.</p>
      </div>
    );
  }
  if (status.isError || packs.isError) return <div className="page onb"><PageHead title="Einrichtung" /><div className="alert alert-error" role="alert">{message(status.error ?? packs.error)}</div></div>;
  if (step === null || !packs.data) return <div className="page onb" aria-busy="true"><PageHead title="Einrichtung" /></div>;

  return (
    <div className="page onb">
      <PageHead title="Einrichtung" intro="Fünf kurze Schritte, dann stehen die ersten Kontrollen auf Heute. Du kannst jederzeit aufhören und später weitermachen." />
      <ol className="steps" aria-label="Schritte">
        {STEPS.map((label, i) => (
          <li key={label} data-state={i < step ? 'done' : i === step ? 'now' : 'todo'} aria-current={i === step ? 'step' : undefined}>
            <span data-n={i + 1}>{label}<span className="onb-of"> (von {STEPS.length})</span></span>
          </li>
        ))}
      </ol>
      {step === 0 && <TypeStep packs={packs.data} value={type} onNext={(t) => { setType(t); setStep(1); }} />}
      {step === 1 && type && <EquipmentStep pack={packs.data.find((p) => p.key === type)!} type={type} onBack={() => setStep(0)} onDone={() => setStep(2)} />}
      {step === 2 && <ClosedDaysStep onBack={() => setStep(1)} onDone={() => setStep(3)} />}
      {step === 3 && <TeamStep onDone={() => setStep(4)} />}
      {step === 4 && <FinishStep type={type} />}
    </div>
  );
}

function TypeStep({ packs, value, onNext }: { packs: PackSummary[]; value: BusinessType | null; onNext: (t: BusinessType) => void }) {
  const [picked, setPicked] = useState<BusinessType | null>(value);
  const detail = useQuery({ queryKey: ['pack', picked], queryFn: () => api<PackDetail>(`/packs/${picked}`), enabled: !!picked });
  return (
    <form className="onb-step onb-type-step" onSubmit={(e) => { e.preventDefault(); if (picked) onNext(picked); }}>
      <fieldset className="choice onb-types">
        <legend><h2>Was für ein Betrieb bist Du?</h2></legend>
        {packs.map((p) => (
          <label key={p.key}>
            <input type="radio" name="type" value={p.key} checked={picked === p.key} onChange={() => setPicked(p.key as BusinessType)} />
            <span className="o">{BUSINESS_TYPE[p.key as BusinessType] ?? p.label}</span>
            <span className="d">{p.description}</span>
          </label>
        ))}
      </fieldset>
      {picked && detail.data && (
        <section className="onb-preview" aria-label="Das kommt in Deinen Plan">
          <h3>Das kommt in Deinen Plan</h3>
          <ul>{detail.data.templates.map((t) => <li key={t.key}><span>{t.name}</span><span className="meta">{t.scheduleText}</span></li>)}</ul>
          <p className="meta">Jede Vorlage nennt ihre Rechtsgrundlage. Alles lässt sich danach im Plan ändern.</p>
          <details className="onb-reading">
            <summary>Weiterlesen</summary>
            <ul>
              {detail.data.furtherReading.map((l) => (
                <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{l.title}<ExternalLink size={16} aria-hidden /></a></li>
              ))}
            </ul>
          </details>
        </section>
      )}
      <div className="onb-foot">
        <BigAction type="submit" icon={ArrowRight} disabled={!picked}>Weiter zu den Geräten</BigAction>
      </div>
    </form>
  );
}

function EquipmentStep({ pack, type, onBack, onDone }: { pack: PackSummary; type: BusinessType; onBack: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const [units, setUnits] = useState<Unit[]>(() => pack.equipmentSuggestions.map((e, i) => ({ id: `s${i}`, on: true, name: e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<InstallResult>();
  const set = (id: string, patch: Partial<Unit>) => setUnits((us) => us.map((u) => (u.id === id ? { ...u, ...patch } : u)));

  async function install(e: FormEvent) {
    e.preventDefault();
    const chosen = units.filter((u) => u.on && u.name.trim());
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<InstallResult>(`/packs/${type}/install`, { method: 'POST', body: { businessType: type, equipment: chosen.map((u) => ({ name: u.name.trim(), kind: u.kind, ...(u.limitProfileKey ? { limitProfileKey: u.limitProfileKey } : {}) })) } });
      setResult(r);
      await qc.invalidateQueries();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="onb-step">
        <div className="alert alert-ok" role="status">
          <strong><Check size={18} aria-hidden /> Paket installiert.</strong> {result.templates.added.length} Vorlagen neu{result.templates.kept.length ? `, ${result.templates.kept.length} vorhandene unverändert` : ''}, {result.equipment} {result.equipment === 1 ? 'Gerät' : 'Geräte'} angelegt.
        </div>
        <div className="onb-foot">
          <BigAction icon={ArrowRight} onClick={onDone}>Weiter zu den Ruhetagen</BigAction>
        </div>
      </div>
    );
  }

  return (
    <form className="onb-step" onSubmit={install}>
      <h2>Welche Geräte hast Du?</h2>
      <p className="meta">Haken weg bei allem, was Du nicht hast. Gib jedem Gerät den Namen, unter dem es in der Küche bekannt ist.</p>
      <ul className="onb-units">
        {units.map((u) => (
          <li key={u.id} data-off={!u.on || undefined}>
            <label className="onb-unit-on">
              <input type="checkbox" checked={u.on} onChange={(e) => set(u.id, { on: e.target.checked })} />
              <span className="sr-only">{u.name || EQUIPMENT_KIND[u.kind]} übernehmen</span>
            </label>
            <div className="onb-unit-body">
              <input className="input" aria-label={`Name für ${EQUIPMENT_KIND[u.kind]}`} placeholder="Name, z. B. Getränkekühlschrank" value={u.name} maxLength={80} disabled={!u.on} onChange={(e) => set(u.id, { name: e.target.value })} />
              {u.id.startsWith('n') ? (
                <select className="select" aria-label="Art des Geräts" value={u.kind} onChange={(e) => { const kind = e.target.value as EquipmentKind; set(u.id, { kind, limitProfileKey: DEFAULT_PROFILE[kind] }); }}>
                  {EQUIPMENT_KINDS.map((k) => <option key={k} value={k}>{EQUIPMENT_KIND[k]}</option>)}
                </select>
              ) : (
                <span className="meta">{EQUIPMENT_KIND[u.kind]}{u.limitProfileKey && PROFILE_TEXT[u.limitProfileKey] ? ` · ${PROFILE_TEXT[u.limitProfileKey]}` : ''}</span>
              )}
            </div>
            {u.id.startsWith('n') && (
              <button type="button" className="icon-btn" aria-label={`${u.name || 'Gerät'} entfernen`} onClick={() => setUnits((us) => us.filter((x) => x.id !== u.id))}><Trash2 size={20} aria-hidden /></button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn onb-add" onClick={() => setUnits((us) => [...us, { id: `n${Date.now()}`, on: true, name: '', kind: 'fridge', limitProfileKey: 'chilled' }])}>
        <Plus size={20} aria-hidden /> Weiteres Gerät
      </button>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction type="submit" icon={Check} busy={busy} sub={`${units.filter((u) => u.on && u.name.trim()).length} Geräte, Paket ${BUSINESS_TYPE[type]}`}>Plan anlegen</BigAction>
        <button type="button" className="btn btn-ghost" onClick={onBack}>Zurück</button>
      </div>
    </form>
  );
}

function ClosedDaysStep({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const existing = useQuery({ queryKey: ['closed-days'], queryFn: () => api<{ kind: string; weekday: number | null }[]>('/plan/closed-days'), retry: false });
  const had = new Set((existing.data ?? []).filter((d) => d.kind === 'weekly').map((d) => d.weekday!));
  const [days, setDays] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const toggle = (d: number) => setDays((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      for (const weekday of days) if (!had.has(weekday)) await api('/plan/closed-days', { method: 'POST', body: { kind: 'weekly', weekday, reason: 'Ruhetag' } });
      onDone();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="onb-step" onSubmit={save}>
      <fieldset className="onb-days">
        <legend><h2>An welchen Tagen ist zu?</h2></legend>
        <p className="meta">An Ruhetagen steht nichts auf Heute, und nichts gilt als versäumt. Urlaub trägst Du später im Plan ein.</p>
        <div className="onb-day-grid">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((d) => (
            <label key={d} className="onb-day">
              <input type="checkbox" checked={days.has(d) || had.has(d)} disabled={had.has(d)} onChange={() => toggle(d)} />
              <span>{WEEKDAY[d]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction type="submit" icon={ArrowRight} busy={busy}>{days.size ? 'Ruhetage speichern' : 'Kein fester Ruhetag'}</BigAction>
        <button type="button" className="btn btn-ghost" onClick={onBack}>Zurück</button>
      </div>
    </form>
  );
}

function TeamStep({ onDone }: { onDone: () => void }) {
  const [added, setAdded] = useState<string[]>([]);
  const [role, setRole] = useState<KitchenRoleKey>('cook');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string>();

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const firstName = String(f.get('firstName')).trim();
    const lastName = String(f.get('lastName')).trim();
    setBusy(true);
    setError(undefined);
    try {
      await api('/staff', { method: 'POST', body: { firstName, lastName, kitchenRole: role } });
      setAdded((a) => [...a, `${firstName} ${lastName}`]);
      form.reset();
      (form.elements.namedItem('firstName') as HTMLInputElement).focus();
    } catch (err) {
      setError(err instanceof ApiError ? err : message(err));
    } finally {
      setBusy(false);
    }
  }
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);

  return (
    <div className="onb-step">
      <h2>Wer misst und hakt ab?</h2>
      <p className="meta">Leg alle an, die Kontrollen erfassen. Ihre PIN für das Küchentablet vergibst Du danach unter Team.</p>
      {added.length > 0 && (
        <ul className="onb-added" aria-label="Schon angelegt">
          {added.map((n) => <li key={n}><Check size={18} aria-hidden /> {n}</li>)}
        </ul>
      )}
      <form className="form onb-person" onSubmit={add}>
        <div className="form-row">
          <div className="field">
            <label htmlFor="onb-first">Vorname</label>
            <input id="onb-first" name="firstName" className="input" required maxLength={100} autoComplete="off" aria-invalid={fieldError('firstName') ? true : undefined} />
          </div>
          <div className="field">
            <label htmlFor="onb-last">Nachname</label>
            <input id="onb-last" name="lastName" className="input" required maxLength={100} autoComplete="off" aria-invalid={fieldError('lastName') ? true : undefined} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="onb-role">Aufgabe in der Küche</label>
          <select id="onb-role" className="select" value={role} onChange={(e) => setRole(e.target.value as KitchenRoleKey)}>
            {(Object.keys(KITCHEN_ROLE) as KitchenRoleKey[]).map((k) => <option key={k} value={k}>{KITCHEN_ROLE[k]}</option>)}
          </select>
        </div>
        {error && <div className="alert alert-error" role="alert">{typeof error === 'string' ? error : (error.problem.errors?.[0]?.message ?? message(error))}</div>}
        <button type="submit" className="btn" aria-busy={busy} disabled={busy}><Plus size={20} aria-hidden /> Person anlegen</button>
      </form>
      <div className="onb-foot">
        <BigAction icon={ArrowRight} onClick={onDone} tone={added.length ? 'primary' : 'secondary'}>{added.length ? 'Weiter' : 'Später anlegen'}</BigAction>
      </div>
    </div>
  );
}

function FinishStep({ type }: { type: BusinessType | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function finish() {
    setBusy(true);
    setError(undefined);
    try {
      await api('/onboarding/complete', { method: 'POST' });
      await qc.invalidateQueries();
      navigate('/');
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <div className="onb-step">
      <h2>Fertig eingerichtet</h2>
      <p>Dein Plan für {type ? BUSINESS_TYPE[type] : 'Deinen Betrieb'} steht. Ab jetzt zeigt Heute, was fällig ist.</p>
      <ul className="onb-next">
        <li>Unter <strong>Plan</strong> passt Du Vorlagen, Zeiten und Grenzwerte an.</li>
        <li>Unter <strong>HACCP-Konzept</strong> liegt ein Entwurf aus dem Paket. Prüf ihn und gib ihn frei.</li>
        <li>Unter <strong>Team</strong> vergibst Du PINs und trägst Belehrungen ein.</li>
      </ul>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction icon={ArrowRight} busy={busy} onClick={finish}>Zu Heute</BigAction>
      </div>
    </div>
  );
}
