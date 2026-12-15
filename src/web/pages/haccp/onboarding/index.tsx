import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, ExternalLink, Plus, Trash2 } from 'lucide-react';
import type { z } from 'zod';
import type { Me } from '../../../../shared/auth.ts';
import { EQUIPMENT_KINDS, KITCHEN_ROLES, label, type BusinessType, type EquipmentKind, type KitchenRoleKey } from '../../../../shared/haccp/labels.ts';
import { basisText } from '../../../../shared/haccp/format.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { text, useText, useUiLang, type TextKey } from '../../../lang/index.ts';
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

const STEPS = ['haccp.onb.step.business', 'haccp.onb.step.equipment', 'haccp.onb.step.closed', 'haccp.onb.step.team', 'haccp.onb.step.done'] as const;
type Step = 0 | 1 | 2 | 3 | 4;

/** The limit an added unit is judged against until the owner changes it in the plan. */
const DEFAULT_PROFILE: Partial<Record<EquipmentKind, string>> = { fridge: 'chilled', cold_room: 'chilled', display_cabinet: 'chilled', freezer: 'frozen', freezer_cabinet: 'frozen_cabinet' };
const PROFILES = new Set(['chilled', 'meat', 'poultry', 'meat_preparation', 'offal', 'mince', 'frozen', 'frozen_cabinet']);
const profileText = (key: string | undefined, lang: UiLang) => (key && PROFILES.has(key) ? text(lang, `haccp.onb.profile.${key}` as TextKey) : '');

const message = (err: unknown, lang: UiLang) => (err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : text(lang, 'haccp.onb.failedRetry'));

/** Onboarding wizard (`/einrichtung`): business type, equipment, closed days, team, then Heute. Can be left and resumed. */
export function OnboardingPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.onb.title'));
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
        <PageHead title={tx('haccp.onb.title')} />
        <p>{tx('haccp.onb.notOwner')}</p>
      </div>
    );
  }
  if (status.isError || packs.isError) return <div className="page onb"><PageHead title={tx('haccp.onb.title')} /><div className="alert alert-error" role="alert">{message(status.error ?? packs.error, lang)}</div></div>;
  if (step === null || !packs.data) return <div className="page onb" aria-busy="true"><PageHead title={tx('haccp.onb.title')} /></div>;

  return (
    <div className="page onb">
      <PageHead title={tx('haccp.onb.title')} intro={tx('haccp.onb.intro')} />
      <ol className="steps" aria-label={tx('haccp.onb.steps')}>
        {STEPS.map((label, i) => (
          <li key={label} data-state={i < step ? 'done' : i === step ? 'now' : 'todo'} aria-current={i === step ? 'step' : undefined}>
            <span data-n={i + 1}>{tx(label)}<span className="onb-of"> {tx('haccp.onb.of', { n: STEPS.length })}</span></span>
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
  const tx = useText();
  const { lang } = useUiLang();
  const [picked, setPicked] = useState<BusinessType | null>(value);
  const detail = useQuery({ queryKey: ['pack', picked], queryFn: () => api<PackDetail>(`/packs/${picked}`), enabled: !!picked });
  return (
    <form className="onb-step onb-type-step" onSubmit={(e) => { e.preventDefault(); if (picked) onNext(picked); }}>
      <fieldset className="choice onb-types">
        <legend><h2>{tx('haccp.onb.whatBusiness')}</h2></legend>
        {packs.map((p) => (
          <label key={p.key}>
            <input type="radio" name="type" value={p.key} checked={picked === p.key} onChange={() => setPicked(p.key as BusinessType)} />
            <span className="o">{label(lang, 'BUSINESS_TYPE', p.key as BusinessType)}</span>
            {/* shortcut: pack descriptions exist in German only; English hides them until packs carry English texts. */}
            {lang === 'de' && <span className="d">{p.description}</span>}
          </label>
        ))}
      </fieldset>
      {picked && detail.data && (
        <section className="onb-preview" aria-label={tx('haccp.onb.preview')}>
          <h3>{tx('haccp.onb.preview')}</h3>
          <ul>{detail.data.templates.map((t) => <li key={t.key}><span>{t.name}</span><span className="meta">{lang === 'de' ? t.scheduleText : `${label(lang, 'TEMPLATE_CATEGORY', t.category as 'other')} · ${basisText(t.legalBasis, lang)}`}</span></li>)}</ul>
          <p className="meta">{tx('haccp.onb.previewHint')}{lang === 'en' && ` ${tx('haccp.onb.packGerman')}`}</p>
          <details className="onb-reading">
            <summary>{tx('haccp.onb.reading')}</summary>
            <ul>
              {detail.data.furtherReading.map((l) => (
                <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{l.title}<ExternalLink size={16} aria-hidden /></a></li>
              ))}
            </ul>
          </details>
        </section>
      )}
      <div className="onb-foot">
        <BigAction type="submit" icon={ArrowRight} disabled={!picked}>{tx('haccp.onb.toEquipment')}</BigAction>
      </div>
    </form>
  );
}

function EquipmentStep({ pack, type, onBack, onDone }: { pack: PackSummary; type: BusinessType; onBack: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  // Suggested names come from the pack in German; in English the unit type stands in until the owner renames it.
  const [units, setUnits] = useState<Unit[]>(() => pack.equipmentSuggestions.map((e, i) => ({ id: `s${i}`, on: true, name: lang === 'en' ? `${label('en', 'EQUIPMENT_KIND', e.kind)} ${pack.equipmentSuggestions.slice(0, i + 1).filter((x) => x.kind === e.kind).length}` : e.name, kind: e.kind, limitProfileKey: e.limitProfileKey })));
  const kindName = (k: EquipmentKind) => label(lang, 'EQUIPMENT_KIND', k);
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
      setError(message(err, lang));
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="onb-step">
        <div className="alert alert-ok" role="status">
          <strong><Check size={18} aria-hidden /> {tx('haccp.onb.installed')}</strong> {tx('haccp.onb.installedLine', { added: result.templates.added.length, kept: result.templates.kept.length ? tx('haccp.onb.kept', { n: result.templates.kept.length }) : '', units: tx(result.equipment === 1 ? 'haccp.common.unit1' : 'haccp.common.unitN', { n: result.equipment }) })}
        </div>
        <div className="onb-foot">
          <BigAction icon={ArrowRight} onClick={onDone}>{tx('haccp.onb.toClosed')}</BigAction>
        </div>
      </div>
    );
  }

  return (
    <form className="onb-step" onSubmit={install}>
      <h2>{tx('haccp.onb.whichUnits')}</h2>
      <p className="meta">{tx('haccp.onb.unitsHint')}</p>
      <ul className="onb-units">
        {units.map((u) => (
          <li key={u.id} data-off={!u.on || undefined}>
            <label className="onb-unit-on">
              <input type="checkbox" checked={u.on} onChange={(e) => set(u.id, { on: e.target.checked })} />
              <span className="sr-only">{tx('haccp.onb.take', { name: u.name || kindName(u.kind) })}</span>
            </label>
            <div className="onb-unit-body">
              <input className="input" aria-label={tx('haccp.onb.nameFor', { kind: kindName(u.kind) })} placeholder={tx('haccp.onb.namePh')} value={u.name} maxLength={80} disabled={!u.on} onChange={(e) => set(u.id, { name: e.target.value })} />
              {u.id.startsWith('n') ? (
                <select className="select" aria-label={tx('haccp.onb.kindOf')} value={u.kind} onChange={(e) => { const kind = e.target.value as EquipmentKind; set(u.id, { kind, limitProfileKey: DEFAULT_PROFILE[kind] }); }}>
                  {EQUIPMENT_KINDS.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
                </select>
              ) : (
                <span className="meta">{kindName(u.kind)}{profileText(u.limitProfileKey, lang) ? ` · ${profileText(u.limitProfileKey, lang)}` : ''}</span>
              )}
            </div>
            {u.id.startsWith('n') && (
              <button type="button" className="icon-btn" aria-label={tx('haccp.onb.remove', { name: u.name || tx('haccp.onb.unit') })} onClick={() => setUnits((us) => us.filter((x) => x.id !== u.id))}><Trash2 size={20} aria-hidden /></button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn onb-add" onClick={() => setUnits((us) => [...us, { id: `n${Date.now()}`, on: true, name: '', kind: 'fridge', limitProfileKey: 'chilled' }])}>
        <Plus size={20} aria-hidden /> {tx('haccp.onb.addUnit')}
      </button>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction type="submit" icon={Check} busy={busy} sub={tx('haccp.onb.planSub', { n: units.filter((u) => u.on && u.name.trim()).length, pack: label(lang, 'BUSINESS_TYPE', type) })}>{tx('haccp.onb.createPlan')}</BigAction>
        <button type="button" className="btn btn-ghost" onClick={onBack}>{tx('haccp.onb.back')}</button>
      </div>
    </form>
  );
}

function ClosedDaysStep({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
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
      for (const weekday of days) if (!had.has(weekday)) await api('/plan/closed-days', { method: 'POST', body: { kind: 'weekly', weekday, reason: tx('haccp.onb.closedReason') } });
      onDone();
    } catch (err) {
      setError(message(err, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="onb-step" onSubmit={save}>
      <fieldset className="onb-days">
        <legend><h2>{tx('haccp.onb.whenClosed')}</h2></legend>
        <p className="meta">{tx('haccp.onb.closedHint')}</p>
        <div className="onb-day-grid">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((d) => (
            <label key={d} className="onb-day">
              <input type="checkbox" checked={days.has(d) || had.has(d)} disabled={had.has(d)} onChange={() => toggle(d)} />
              <span>{label(lang, 'WEEKDAY', d)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction type="submit" icon={ArrowRight} busy={busy}>{tx(days.size ? 'haccp.onb.saveClosed' : 'haccp.onb.noClosed')}</BigAction>
        <button type="button" className="btn btn-ghost" onClick={onBack}>{tx('haccp.onb.back')}</button>
      </div>
    </form>
  );
}

function TeamStep({ onDone }: { onDone: () => void }) {
  const tx = useText();
  const { lang } = useUiLang();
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
      setError(err instanceof ApiError ? err : message(err, lang));
    } finally {
      setBusy(false);
    }
  }
  const fieldError = (k: string) => (error instanceof ApiError ? error.fieldError(k) : undefined);

  return (
    <div className="onb-step">
      <h2>{tx('haccp.onb.who')}</h2>
      <p className="meta">{tx('haccp.onb.whoHint')}</p>
      {added.length > 0 && (
        <ul className="onb-added" aria-label={tx('haccp.onb.added')}>
          {added.map((n) => <li key={n}><Check size={18} aria-hidden /> {n}</li>)}
        </ul>
      )}
      <form className="form onb-person" onSubmit={add}>
        <div className="form-row">
          <div className="field">
            <label htmlFor="onb-first">{tx('haccp.team.firstName')}</label>
            <input id="onb-first" name="firstName" className="input" required maxLength={100} autoComplete="off" aria-invalid={fieldError('firstName') ? true : undefined} />
          </div>
          <div className="field">
            <label htmlFor="onb-last">{tx('haccp.team.lastName')}</label>
            <input id="onb-last" name="lastName" className="input" required maxLength={100} autoComplete="off" aria-invalid={fieldError('lastName') ? true : undefined} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="onb-role">{tx('haccp.onb.task')}</label>
          <select id="onb-role" className="select" value={role} onChange={(e) => setRole(e.target.value as KitchenRoleKey)}>
            {KITCHEN_ROLES.map((k) => <option key={k} value={k}>{label(lang, 'KITCHEN_ROLE', k)}</option>)}
          </select>
        </div>
        {error && <div className="alert alert-error" role="alert">{typeof error === 'string' ? error : (error.problem.errors?.[0]?.message ?? message(error, lang))}</div>}
        <button type="submit" className="btn" aria-busy={busy} disabled={busy}><Plus size={20} aria-hidden /> {tx('haccp.onb.addPerson')}</button>
      </form>
      <div className="onb-foot">
        <BigAction icon={ArrowRight} onClick={onDone} tone={added.length ? 'primary' : 'secondary'}>{tx(added.length ? 'haccp.onb.next' : 'haccp.onb.later')}</BigAction>
      </div>
    </div>
  );
}

function FinishStep({ type }: { type: BusinessType | null }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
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
      setError(message(err, lang));
      setBusy(false);
    }
  }
  return (
    <div className="onb-step">
      <h2>{tx('haccp.onb.doneTitle')}</h2>
      <p>{tx('haccp.onb.donePlan', { type: type ? label(lang, 'BUSINESS_TYPE', type) : tx('haccp.onb.yourBusiness') })}</p>
      <ul className="onb-next">
        <li>{tx('haccp.onb.nextPlanPre')} <strong>{tx('haccp.onb.planWord')}</strong> {tx('haccp.onb.nextPlan')}</li>
        <li>{tx('haccp.onb.nextPlanPre')} <strong>{tx('haccp.onb.conceptWord')}</strong> {tx('haccp.onb.nextConcept')}</li>
        <li>{tx('haccp.onb.nextPlanPre')} <strong>{tx('haccp.onb.teamWord')}</strong> {tx('haccp.onb.nextTeam')}</li>
      </ul>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="onb-foot">
        <BigAction icon={ArrowRight} busy={busy} onClick={finish}>{tx('haccp.onb.toToday')}</BigAction>
      </div>
    </div>
  );
}
