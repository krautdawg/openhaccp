import { useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { todayIn } from '../../../../shared/dates.ts';
import type { ConceptOverview, ConceptStep, ConceptVersion } from '../../../../shared/haccp/concept.ts';
import { labels, type Classification, type HazardKind } from '../../../../shared/haccp/labels.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';

type Step = { key: number; processStep: string; hazard: string; hazardKind: HazardKind; controlMeasure: string; classification: Classification; criticalLimit: string; monitoring: string; correctiveAction: string; verification: string; responsible: string; templateId: string };
let seq = 0;
const toStep = (s: Partial<ConceptStep>): Step => ({
  key: ++seq, processStep: s.processStep ?? '', hazard: s.hazard ?? '', hazardKind: s.hazardKind ?? 'biological', controlMeasure: s.controlMeasure ?? '', classification: s.classification ?? 'PRP',
  criticalLimit: s.criticalLimit ?? '', monitoring: s.monitoring ?? '', correctiveAction: s.correctiveAction ?? '', verification: s.verification ?? '', responsible: s.responsible ?? '', templateId: s.templateId ?? '',
});
const out = ({ key: _k, ...s }: Step) => ({ ...s, criticalLimit: s.criticalLimit || null, monitoring: s.monitoring || null, correctiveAction: s.correctiveAction || null, verification: s.verification || null, responsible: s.responsible || null, templateId: s.templateId || null });

/** The draft editor: business description, ordered steps, save, release with "gültig ab", discard. */
export function ConceptEditor({ draft, templates }: { draft: ConceptVersion; templates: ConceptOverview['templates'] }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.cc.edTitle'));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [scopeNote, setScope] = useState(draft.scopeNote ?? '');
  const [changeNote, setChange] = useState(draft.changeNote ?? '');
  const [steps, setSteps] = useState(() => draft.steps.map(toStep));
  const [etag, setEtag] = useState(draft.etag);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [openKey, setOpenKey] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [validFrom, setValidFrom] = useState(today);

  const edit = (fn: (s: Step[]) => Step[]) => { setSteps(fn); setDirty(true); setNotice(undefined); };
  const patch = (key: number, p: Partial<Step>) => edit((all) => all.map((s) => (s.key === key ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => edit((all) => { const n = [...all]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  const errorAt = (i: number, f: string) => error?.fieldError(`steps.${i}.${f}`);
  const message = (e: unknown) => (e instanceof ApiError ? (e.problem.errors?.[0]?.message ?? e.problem.detail ?? e.problem.title) : tx('haccp.common.failed'));

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      const v = await api<ConceptVersion>('/haccp/concept/draft', { method: 'PUT', ifMatch: etag, body: { scopeNote: scopeNote || null, changeNote: changeNote || null, steps: steps.map(out) } });
      setEtag(v.etag);
      setDirty(false);
      setNotice(tx('haccp.cc.saved'));
      await qc.invalidateQueries({ queryKey: ['concept'] });
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e : undefined);
      const bad = e instanceof ApiError ? e.problem.errors?.find((x) => x.field.startsWith('steps.')) : undefined;
      if (bad) setOpenKey(steps[Number(bad.field.split('.')[1])]?.key ?? null);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function release() {
    if (dirty && !(await save())) { dialog.current?.close(); return; }
    setBusy(true);
    try {
      await api('/haccp/concept/draft/release', { method: 'POST', body: { validFrom } });
      dialog.current?.close();
      await qc.invalidateQueries({ queryKey: ['concept'] });
      navigate('/haccp-konzept');
    } catch (e) {
      setError(e instanceof ApiError ? e : undefined);
      dialog.current?.close();
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (!window.confirm(tx('haccp.cc.discardConfirm'))) return;
    await api('/haccp/concept/draft', { method: 'DELETE' });
    await qc.invalidateQueries({ queryKey: ['concept'] });
    navigate('/haccp-konzept');
  }

  return (
    <div className="page cc-editor">
      <p className="crumbs"><Link to="/haccp-konzept">{tx('haccp.cc.title')}</Link> / {tx('haccp.cc.draft')}</p>
      <PageHead title={tx('haccp.cc.draftVersion', { n: draft.version })} intro={tx('haccp.cc.edIntro')} />

      <div className="form cc-meta">
        <div className="field">
          <label htmlFor="cc-scope">{tx('haccp.cc.scope')}</label>
          <textarea id="cc-scope" className="textarea" maxLength={4000} value={scopeNote} placeholder={tx('haccp.cc.scopePh')} onChange={(e) => { setScope(e.target.value); setDirty(true); }} />
        </div>
        <div className="field">
          <label htmlFor="cc-change">{tx('haccp.cc.changeLabel')}</label>
          <input id="cc-change" className="input" maxLength={500} value={changeNote} placeholder={tx('haccp.cc.changePh')} onChange={(e) => { setChange(e.target.value); setDirty(true); }} />
        </div>
      </div>

      <h2 className="cc-h2">{tx('haccp.cc.steps')} <span className="meta">({steps.length})</span></h2>
      <ol className="cc-edit-list">
        {steps.map((s, i) => {
          const hasError = !!error?.problem.errors?.some((x) => x.field.startsWith(`steps.${i}.`));
          const isCcp = s.classification === 'CCP';
          return (
            <li key={s.key} data-error={hasError || undefined}>
              <details open={openKey === s.key || hasError || !s.processStep} onToggle={(e) => (e.currentTarget.open ? setOpenKey(s.key) : openKey === s.key && setOpenKey(null))}>
                <summary>
                  <span className="cc-num" aria-hidden>{i + 1}</span>
                  <span className="cc-sum-title">{s.processStep || tx('haccp.cc.newStep')}</span>
                  <span className="cc-class" data-c={s.classification}>{s.classification}</span>
                  {hasError && <span className="cc-sum-err">{tx('haccp.cc.check')}</span>}
                </summary>
                <div className="cc-step-form">
                  <div className="form-row">
                    <Text label={tx('haccp.cc.step')} value={s.processStep} max={200} error={errorAt(i, 'processStep')} onChange={(v) => patch(s.key, { processStep: v })} />
                    <div className="field">
                      <label htmlFor={`cls-${s.key}`}>{tx('haccp.cc.class')}</label>
                      <select id={`cls-${s.key}`} className="select" value={s.classification} onChange={(e) => patch(s.key, { classification: e.target.value as Classification })}>
                        {Object.entries(labels(lang, 'CLASSIFICATION')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="form-row">
                    <Text label={tx('haccp.cc.hazard')} value={s.hazard} max={500} error={errorAt(i, 'hazard')} onChange={(v) => patch(s.key, { hazard: v })} />
                    <div className="field">
                      <label htmlFor={`hk-${s.key}`}>{tx('haccp.cc.hazardKind')}</label>
                      <select id={`hk-${s.key}`} className="select" value={s.hazardKind} onChange={(e) => patch(s.key, { hazardKind: e.target.value as HazardKind })}>
                        {Object.entries(labels(lang, 'HAZARD_KIND')).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </div>
                  </div>
                  <Text label={tx('haccp.cc.controlLong')} value={s.controlMeasure} max={1000} error={errorAt(i, 'controlMeasure')} onChange={(v) => patch(s.key, { controlMeasure: v })} />
                  <div className="form-row">
                    <Text label={isCcp ? tx('haccp.cc.limit') : tx('haccp.cc.opt', { label: tx('haccp.cc.limit') })} value={s.criticalLimit} max={300} error={errorAt(i, 'criticalLimit')} onChange={(v) => patch(s.key, { criticalLimit: v })} />
                    <Text label={isCcp ? tx('haccp.cc.monitoring') : tx('haccp.cc.opt', { label: tx('haccp.cc.monitoring') })} value={s.monitoring} max={500} error={errorAt(i, 'monitoring')} onChange={(v) => patch(s.key, { monitoring: v })} />
                  </div>
                  <div className="form-row">
                    <Text label={isCcp ? tx('haccp.cc.corrective') : tx('haccp.cc.opt', { label: tx('haccp.cc.corrective') })} value={s.correctiveAction} max={500} error={errorAt(i, 'correctiveAction')} onChange={(v) => patch(s.key, { correctiveAction: v })} />
                    <Text label={tx('haccp.cc.opt', { label: tx('haccp.cc.verification') })} value={s.verification} max={500} onChange={(v) => patch(s.key, { verification: v })} />
                  </div>
                  <div className="form-row">
                    <Text label={tx('haccp.cc.opt', { label: tx('haccp.cc.responsible') })} value={s.responsible} max={120} onChange={(v) => patch(s.key, { responsible: v })} />
                    <div className="field">
                      <label htmlFor={`tpl-${s.key}`}>{tx('haccp.cc.loggedIn')}</label>
                      <select id={`tpl-${s.key}`} className="select" value={s.templateId} onChange={(e) => patch(s.key, { templateId: e.target.value })}>
                        <option value="">{tx('haccp.cc.noTemplate')}</option>
                        {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="actions-row cc-step-actions">
                    <button type="button" className="btn" disabled={i === 0} aria-label={tx('haccp.cc.up')} title={tx('haccp.cc.up')} onClick={() => move(i, -1)}><ArrowUp size={18} aria-hidden /></button>
                    <button type="button" className="btn" disabled={i === steps.length - 1} aria-label={tx('haccp.cc.down')} title={tx('haccp.cc.down')} onClick={() => move(i, 1)}><ArrowDown size={18} aria-hidden /></button>
                    <button type="button" className="btn btn-ghost" onClick={() => edit((all) => all.filter((x) => x.key !== s.key))}><Trash2 size={18} aria-hidden />{tx('haccp.cc.removeStep')}</button>
                  </div>
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn" onClick={() => { const n = toStep({}); edit((all) => [...all, n]); setOpenKey(n.key); }}><Plus size={18} aria-hidden />{tx('haccp.cc.addStep')}</button>
      <p className="cc-discard"><button type="button" className="linklike" onClick={() => void discard()}>{tx('haccp.cc.discard')}</button></p>

      <div className="cc-savebar" role="region" aria-label={tx('haccp.cc.saveBar')}>
        <p aria-live="polite" className={error ? 'cc-save-err' : 'meta'}>{error ? message(error) : notice ?? tx(dirty ? 'haccp.cc.unsaved' : 'haccp.cc.allSaved')}</p>
        <div className="cc-save-actions">
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => void save()}>{tx('haccp.common.save')}</button>
          <button type="button" className="btn btn-primary" disabled={busy || !steps.length} onClick={() => { setError(undefined); dialog.current?.showModal(); }}>{tx('haccp.cc.release')}</button>
        </div>
      </div>

      <dialog ref={dialog} className="stepup cc-release" aria-labelledby="cc-rel-title">
        <h2 id="cc-rel-title">{tx('haccp.cc.releaseN', { n: draft.version })}</h2>
        <p>{tx('haccp.cc.releaseText')}</p>
        <div className="field">
          <label htmlFor="cc-from">{tx('haccp.cc.validFromLabel')}</label>
          <input id="cc-from" type="date" className="input" min={today} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </div>
        <div className="actions-row">
          <button type="button" className="btn btn-primary" aria-busy={busy || undefined} disabled={busy || !validFrom} onClick={() => void release()}>{tx(dirty ? 'haccp.cc.saveRelease' : 'haccp.cc.releaseShort')}</button>
          <button type="button" className="btn btn-ghost" onClick={() => dialog.current?.close()}>{tx('haccp.common.cancel')}</button>
        </div>
      </dialog>
    </div>
  );
}

function Text({ label, value, max, error, onChange }: { label: string; value: string; max: number; error?: string; onChange: (v: string) => void }) {
  const fieldId = useId();
  return (
    <div className="field">
      <label htmlFor={fieldId}>{label}</label>
      <textarea id={fieldId} className="textarea cc-text" rows={2} maxLength={max} value={value} aria-invalid={error ? true : undefined} onChange={(e) => onChange(e.target.value)} />
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}
