import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Check, CircleCheck, ListChecks, SkipForward, TriangleAlert } from 'lucide-react';
import type { CaptureForm, DueView, Entry } from '../../../../shared/haccp/checks.ts';
import { evaluate, normaliseValues } from '../../../../shared/haccp/evaluate.ts';
import { isValueField, type Evaluation, type Field, type TemplateDefinition } from '../../../../shared/haccp/fields.ts';
import { applyTexts, type Lang } from '../../../../shared/haccp/i18n.ts';
import { POSTPONABLE_CATEGORIES } from '../../../../shared/haccp/labels.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { BigAction } from '../../../components/kit/BigAction.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { CaptureScope, useLang, useT } from '../../../i18n/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { loadCaptureForm, submitEntry, submitSkip, type EntryInput, type PerformerPin } from '../../../offline/index.ts';
import { FieldInput, isNaRaw, nowHHMM, PhotoInput, toApi, todayISO, type Raw } from './FieldInput.tsx';
import { rawFromEntry } from './correct.ts';
import { problemText } from './lang.ts';
import { PerformerStep, type Performer as Person } from './PerformerStep.tsx';
import { dayIn, numberText, type T } from './today.ts';

export type Target =
  | { kind: 'due'; due: DueView }
  | { kind: 'new'; templateId: string; title: string; scope: 'organization' | 'equipment'; equipment: { id: string; name: string }[] }
  | { kind: 'correct'; entryId: string; templateId: string; equipmentId: string | null; title: string };

type Step = 'form' | 'who';

const draftKey = (templateId: string, equipmentId: string | null) => `openhaccp:draft:${templateId}:${equipmentId ?? ''}`;

/** Initial raw values: "jetzt" for times, today for dates; a device draft (two-time templates) wins for its fields. */
function initialValues(def: TemplateDefinition, key: string | null): Record<string, Raw> {
  const v: Record<string, Raw> = {};
  for (const f of def.fields) if (f.type === 'time') v[f.key] = nowHHMM();
  else if (f.type === 'date') v[f.key] = todayISO();
  if (!key) return v;
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string, Raw> | null;
    if (!draft) return v;
    // The end of a duration rule is now, not when the draft was saved.
    const ends = new Set(def.rules.map((r) => r.to));
    for (const [k, val] of Object.entries(draft)) if (!ends.has(k)) v[k] = val;
  } catch { /* a broken draft is ignored */ }
  return v;
}

/** Seconds of no input after which a station returns from a person's language to its own (design.md §6). */
const PERSON_LANG_IDLE_MS = 60_000;

interface Props {
  target: Target;
  station: boolean;
  canWrite: boolean;
  /** Postponing is for `plan` or `deviations` with write. */
  canPostpone?: boolean;
  /** The site shown on Heute: business-wide entries are filed there. */
  siteId?: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

/**
 * The capture panel: every field of the template in the capture language, the judgement against the limits on the
 * device (the shared evaluate, as the server), the corrective action with its photo when the template asks for one, a
 * remark, and at a station the name and PIN step. Also used for a correction, for skipping and for postponing a due.
 */
export function CaptureSheet(props: Props) {
  const lang = useLang();
  // At a station the tapped person's language holds until saving or 60 seconds without input.
  const [personLang, setPersonLang] = useState<Lang | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touch = () => {
    if (!personLang) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setPersonLang(null), PERSON_LANG_IDLE_MS);
  };
  useEffect(() => {
    touch();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personLang]);
  return (
    <CaptureScope lang={personLang ?? lang}>
      <div onPointerDown={touch} onKeyDown={touch}>
        <SheetInner {...props} onPerson={(p) => props.station && setPersonLang(p?.preferredLanguage ?? null)} />
      </div>
    </CaptureScope>
  );
}

function SheetInner({ target, station, canWrite, canPostpone, siteId, onClose, onSaved, onPerson }: Props & { onPerson: (p: Person | null) => void }) {
  const t = useT();
  const lang = useLang();
  const [equipmentId, setEquipmentId] = useState<string | null>(target.kind === 'due' ? target.due.equipmentId : target.kind === 'correct' ? target.equipmentId : target.scope === 'equipment' && target.equipment.length === 1 ? target.equipment[0]!.id : null);
  const templateId = target.kind === 'due' ? target.due.templateId : target.templateId;
  const needsUnit = target.kind === 'new' && target.scope === 'equipment' && !equipmentId;
  const form = useQuery({
    queryKey: ['capture-form', templateId, equipmentId, lang],
    queryFn: () => loadCaptureForm(templateId, equipmentId, lang),
    enabled: !needsUnit,
  });
  // A correction starts with the values of the entry it corrects.
  const corrected = useQuery({
    queryKey: ['record-entry', target.kind === 'correct' ? target.entryId : null],
    queryFn: () => api<{ entry: Entry }>(`/record/entries/${target.kind === 'correct' ? target.entryId : ''}`),
    enabled: target.kind === 'correct',
  });
  const name = form.data?.texts.name ?? (target.kind === 'due' ? target.due.templateName : target.kind === 'new' ? target.title : form.data?.templateName ?? target.title);
  const unit = target.kind === 'due' ? target.due.equipmentName : form.data?.equipment?.name;
  const title = target.kind === 'correct' ? t('capture.correctTitle', { title: target.title }) : `${name}${unit ? `: ${unit}` : ''}`;

  return (
    <Sheet title={title} open onClose={onClose}>
      {needsUnit && target.kind === 'new' ? (
        <section aria-labelledby="cap-unit-h">
          <h3 id="cap-unit-h" className="cap-step-h">{t('capture.whichUnit')}</h3>
          {target.equipment.length === 0 ? <p className="alert alert-warn">{t('capture.noUnit')}</p> : (
            <ul className="cap-units">
              {target.equipment.map((e) => <li key={e.id}><button type="button" className="cap-unit" onClick={() => setEquipmentId(e.id)}>{e.name}</button></li>)}
            </ul>
          )}
        </section>
      ) : form.isError || corrected.isError ? (
        <p className="alert alert-error" role="alert">{t('capture.loadFailed')} {problemText(form.error ?? corrected.error, t, lang).text}</p>
      ) : !form.data || (target.kind === 'correct' && !corrected.data) ? (
        <p className="hint" aria-live="polite">{t('capture.loading')}</p>
      ) : (
        <CaptureBody key={`${templateId}:${equipmentId}`} target={target} form={form.data} equipmentId={equipmentId} station={station} canWrite={canWrite} canPostpone={!!canPostpone} siteId={siteId ?? null} corrected={corrected.data?.entry ?? null} onSaved={onSaved} onPerson={onPerson} />
      )}
    </Sheet>
  );
}

function CaptureBody({ target, form, equipmentId, station, canWrite, canPostpone, siteId, corrected, onSaved, onPerson }: { target: Target; form: CaptureForm; equipmentId: string | null; station: boolean; canWrite: boolean; canPostpone: boolean; siteId: string | null; corrected: Entry | null; onSaved: (message: string) => void; onPerson: (p: Person | null) => void }) {
  const t = useT();
  const lang = useLang();
  const def = useMemo(() => applyTexts(form.definition, form.texts), [form.definition, form.texts]);
  // Only templates with a duration rule (cooling, cook & chill) keep a device draft: their start is hours before the end.
  const draft = def.rules.length > 0 && target.kind !== 'correct' ? draftKey(form.templateId, equipmentId) : null;
  const [values, setValues] = useState<Record<string, Raw>>(() => (corrected ? rawFromEntry(def.fields, corrected.values, lang) : initialValues(def, draft)));
  const hadDraft = useRef(!!draft && !!localStorage.getItem(draft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [action, setAction] = useState<{ key?: string; text: string; photoFileId?: string }>(() => corrected?.correctiveAction ?? { text: '' });
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; detail?: string; doneEntryId?: string; link?: string } | null>(null);
  const [pinProblem, setPinProblem] = useState<{ text: string; locked?: boolean } | null>(null);
  // One measurement time per save attempt: a retry or a double tap sends the same body, so the same idempotency key.
  const performedAt = useRef<string | null>(null);
  // Which action the PIN step finishes: saving the entry or skipping the due.
  const pending = useRef<'save' | 'skip'>('save');
  const limits = useMemo(() => Object.fromEntries(form.limits.map((l) => [l.field, l])), [form.limits]);

  const apiValues = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of def.fields) {
      if (!isValueField(f)) continue;
      const v = toApi(f, values[f.key]);
      if (v !== undefined && f.type !== 'signature') out[f.key] = v;
      if (f.type === 'signature' && typeof values[f.key] === 'string' && !String(values[f.key]).startsWith('data:')) out[f.key] = values[f.key];
    }
    return out;
  }, [def.fields, values]);

  // Judged on the device with the server's own code, so it works without network too.
  const evaluation: Evaluation | null = useMemo(() => {
    try {
      const n = normaliseValues(def, apiValues);
      return evaluate(def, limits, n.values);
    } catch {
      return null;
    }
  }, [apiValues, def, limits]);
  useEffect(() => {
    if (draft) localStorage.setItem(draft, JSON.stringify(values));
  }, [draft, values]);

  const failed = evaluation?.checks.filter((c) => !c.ok) ?? [];
  const deviation = evaluation?.outcome === 'deviation';
  const toFindings = !!def.findings;
  const actionMissing = deviation && !toFindings && !action.key && !action.text.trim();
  const photoMissing = deviation && !toFindings && !!def.photoOnDeviation && !action.photoFileId;
  const postponable = canPostpone && target.kind === 'due' && POSTPONABLE_CATEGORIES.has(target.due.category) && !/^\d/.test(target.due.slot) && !target.due.postponedFrom && (target.due.status === 'open' || target.due.status === 'missed');

  function setValue(k: string, v: Raw) {
    setValues((old) => ({ ...old, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
    setProblem(null);
  }

  function checkLocal() {
    const e: Record<string, string> = {};
    for (const f of def.fields) {
      if (!isValueField(f)) continue;
      const raw = values[f.key];
      if (isNaRaw(raw)) {
        if (raw.reason.trim().length < 3) e[f.key] = t('field.na.reasonMissing');
        continue;
      }
      if (f.required && toApi(f, raw) === undefined) e[f.key] = t('capture.required');
      if ((f.type === 'temperature' || f.type === 'number') && typeof raw === 'string' && raw !== '' && toApi(f, raw) === undefined) e[f.key] = t('capture.numberOnly');
    }
    if (target.kind === 'correct' && reason.trim().length < 3) e._reason = t('capture.reason.missing');
    if (actionMissing) e._action = t('capture.action.missing');
    if (photoMissing) e._photo = t('capture.action.photoRequired');
    setErrors(e);
    return Object.values(e).every((x) => !x);
  }

  async function uploadSignatures() {
    const out = { ...apiValues };
    for (const f of def.fields) {
      const v = values[f.key];
      if (f.type !== 'signature' || typeof v !== 'string' || !v.startsWith('data:')) continue;
      const blob = await (await fetch(v)).blob();
      const up = await uploadFile<{ id: string }>('/checks/files', new File([blob], 'unterschrift.png', { type: 'image/png' }), { purpose: 'signature', templateId: form.templateId });
      setValues((old) => ({ ...old, [f.key]: up.id }));
      out[f.key] = up.id;
    }
    return out;
  }

  async function submit(performer?: PerformerPin) {
    if (step === 'form' && !checkLocal()) return;
    if (station && !performer) {
      pending.current = 'save';
      setStep('who');
      return;
    }
    setBusy(true);
    setProblem(null);
    setPinProblem(null);
    try {
      const vals = await uploadSignatures();
      const correctiveAction = deviation && !toFindings ? { ...(action.key ? { key: action.key } : {}), ...(action.text.trim() ? { text: action.text.trim() } : {}), ...(action.photoFileId ? { photoFileId: action.photoFileId } : {}) } : undefined;
      if (target.kind === 'correct') {
        const entry = await api<Entry>(`/checks/entries/${target.entryId}/corrections`, { method: 'POST', body: { values: vals, reason: reason.trim(), correctiveAction, performer } });
        finish(savedMessage(t, lang, form, def, entry, true));
        return;
      }
      performedAt.current ??= new Date().toISOString();
      const res = await submitEntry(
        { templateId: form.templateId, equipmentId, dueId: target.kind === 'due' ? target.due.id : undefined, performedAt: performedAt.current, values: vals as EntryInput['values'], correctiveAction, ...(note.trim() ? { note: note.trim() } : {}), ...(siteId && !equipmentId ? { siteId } : {}) },
        { performer },
      );
      finish(res.state === 'queued' ? t('offline.queued') : savedMessage(t, lang, form, def, res.entry!, false));
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  function finish(message: string) {
    if (draft) localStorage.removeItem(draft);
    onPerson(null);
    onSaved(message);
  }

  async function skip(performer?: PerformerPin) {
    if (target.kind !== 'due') return;
    if (reason.trim().length < 3) {
      setErrors({ _reason: t('capture.skip.missing') });
      return;
    }
    if (station && !performer) {
      pending.current = 'skip';
      setStep('who');
      return;
    }
    setBusy(true);
    try {
      const res = await submitSkip(target.due.id, reason.trim(), performer);
      finish(res.state === 'queued' ? t('offline.queued') : t('today.skipped', { what: `${target.due.templateName}${target.due.equipmentName ? `, ${target.due.equipmentName}` : ''}` }));
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  async function postpone(why: string) {
    if (target.kind !== 'due') return;
    setBusy(true);
    try {
      await api(`/checks/due/${target.due.id}/postpone`, { method: 'POST', body: { reason: why } });
      finish(t('today.postpone.done', { what: target.due.templateName }));
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  function handle(err: unknown) {
    const p = problemText(err, t, lang);
    const extra = (err as { problem?: { entryId?: string; errors?: { field: string; message: string }[] } }).problem;
    if (p.code === 'pin-invalid' || p.code === 'pin-locked' || p.code === 'pin-missing') {
      setPinProblem({ text: p.text, locked: p.code !== 'pin-invalid' });
      return;
    }
    performedAt.current = null;
    setStep('form');
    if (p.code === 'corrective-action-required') return setErrors({ _action: t('capture.action.missing') });
    if (p.code === 'photo-required') return setErrors({ _photo: t('capture.action.photoRequired') });
    if (p.code === 'validation' && extra?.errors?.length) setErrors(Object.fromEntries(extra.errors.map((e) => [e.field.replace(/^values\./, ''), lang === 'de' ? e.message : t('capture.required')])));
    setProblem({ text: p.text, detail: p.detail, doneEntryId: p.code === 'due-done' ? extra?.entryId : undefined, link: p.code === 'no-staff-person' ? '/team' : undefined });
  }

  if (step === 'who') {
    return <PerformerStep busy={busy} problem={pinProblem} onPick={onPerson} onPin={(p) => void (pending.current === 'skip' ? skip(p) : submit(p))} />;
  }

  return (
    <div className="cap">
      {target.kind === 'due' && target.due.status === 'missed' && <p className="alert alert-warn">{t('capture.missedNote', { day: dayIn(target.due.dueOn, lang) })}</p>}
      {target.kind === 'due' && target.due.note && <p className="cap-due-note">{target.due.note}</p>}
      {target.kind === 'correct' && <p className="cap-lede">{t('capture.correctLede')}</p>}
      {def.intro && target.kind !== 'correct' && <p className="cap-lede">{def.intro}</p>}
      {hadDraft.current && <p className="alert alert-ok"><Check size={16} aria-hidden /> {t('capture.draftRestored')}</p>}

      <div className="cap-fields">
        {def.fields.map((f: Field, i) => (
          <FieldInput key={f.key} field={f} value={values[f.key]} onChange={(v) => setValue(f.key, v)} limit={limits[f.key]} error={errors[f.key]} templateId={form.templateId} autoFocus={i === 0 && (f.type === 'temperature' || f.type === 'number')} suppliers={form.suppliers} />
        ))}
      </div>

      {draft && <p className="hint cap-draft">{t('capture.draftHint')}</p>}

      {def.rules.length > 0 && evaluation && (
        <ul className="cap-rules" aria-live="polite">
          {evaluation.checks.filter((c) => c.rule).map((c) => (
            <li key={c.field} data-ok={c.ok}>
              {c.ok ? <CircleCheck size={20} aria-hidden /> : <TriangleAlert size={20} aria-hidden />}
              <span><strong>{t('capture.duration', { label: c.label, value: typeof c.value === 'number' ? c.value : '–', max: c.max ?? '' })}</strong> {c.ok ? t('capture.duration.ok') : t('capture.duration.tooLong')}<small>{t('capture.basis', { basis: c.basis ?? '' })}</small></span>
            </li>
          ))}
        </ul>
      )}

      {deviation && toFindings && <p className="alert alert-warn cap-findings"><ListChecks size={18} aria-hidden /> {t('capture.findings')}</p>}

      {deviation && !toFindings && (
        <section className="cap-action" aria-labelledby="cap-action-h">
          <h3 id="cap-action-h"><StatusPill status="deviation" label={failed.length ? t('capture.deviationOf', { fields: failed.map((c) => def.fields.find((f) => f.key === c.field)?.label ?? c.label).join(', ') }) : t('capture.deviation')} /></h3>
          <p>{t('capture.action.question')}</p>
          {def.correctiveActions.length > 0 && (
            <div className="cap-choice-list" role="radiogroup" aria-label={t('capture.action.question')}>
              {def.correctiveActions.map((a) => (
                <label key={a.key}>
                  <input type="radio" name="cap-action" checked={action.key === a.key} onChange={() => { setAction({ ...action, key: a.key }); setErrors((e) => ({ ...e, _action: '' })); }} />
                  {a.label}
                </label>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor="cap-action-text">{def.correctiveActions.length ? t('capture.action.ownOptional') : t('capture.action.own')}</label>
            <textarea id="cap-action-text" className="textarea" maxLength={1000} value={action.text} onChange={(e) => { setAction({ ...action, text: e.target.value }); setErrors((x) => ({ ...x, _action: '' })); }} />
          </div>
          {errors._action && <span className="error" role="alert">{errors._action}</span>}
          {def.photoOnDeviation && (
            <>
              <PhotoInput label={t('capture.action.photo')} value={action.photoFileId ?? null} onChange={(id) => { setAction((a) => ({ ...a, photoFileId: id })); setErrors((x) => ({ ...x, _photo: '' })); }} error={errors._photo} templateId={form.templateId} />
              {!errors._photo && <span className="hint">{t('capture.action.photoRequired')}</span>}
            </>
          )}
        </section>
      )}

      {target.kind !== 'correct' && canWrite && (
        <div className="field">
          <label htmlFor="cap-note">{t('capture.note.label')}</label>
          <textarea id="cap-note" className="textarea cap-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <span className="hint">{t('capture.note.hint')}</span>
        </div>
      )}

      {target.kind === 'correct' && (
        <div className="field">
          <label htmlFor="cap-reason">{t('capture.reason.label')}</label>
          <textarea id="cap-reason" className="textarea" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={errors._reason ? true : undefined} />
          {errors._reason && <span className="error" role="alert">{errors._reason}</span>}
        </div>
      )}

      {problem && (
        <div className="alert alert-error" role="alert">
          <strong>{problem.text}</strong> {problem.detail}
          {problem.link && <> <Link to={problem.link}>{t('capture.toTeam')}</Link></>}
          {problem.doneEntryId && <> <Link to={`/protokoll/${problem.doneEntryId}`}>{t('capture.toRecord')}</Link></>}
        </div>
      )}

      {canWrite ? (
        <div className="cap-save">
          <BigAction tone={deviation && !toFindings ? 'danger' : 'primary'} icon={deviation && !toFindings ? TriangleAlert : Check} busy={busy} onClick={() => void submit()} sub={station ? t('capture.thenPin') : undefined}>
            {target.kind === 'correct' ? t('capture.saveCorrection') : deviation && !toFindings ? t('capture.saveDeviation') : t('capture.save')}
          </BigAction>
        </div>
      ) : (
        <p className="hint">{t('capture.readOnly')}</p>
      )}

      {canWrite && target.kind === 'due' && <ReasonPart icon={SkipForward} open={t('capture.skip.open')} title={t('capture.skip')} hint={t('capture.skip.hint')} label={t('capture.skip.label')} action={t('capture.skip')} reason={reason} setReason={setReason} error={errors._reason} busy={busy} onGo={() => void skip()} />}
      {postponable && <PostponePart busy={busy} onGo={(why) => void postpone(why)} />}
      {def.legalBasis && <p className="cap-basis cap-legal">{t('capture.legalBasis')} <a href={def.sourceUrl} target="_blank" rel="noreferrer">{def.legalBasis}</a></p>}
    </div>
  );
}

/** A secondary action that needs a reason: a quiet button, then a reason field and the action. */
function ReasonPart({ icon: Icon, open: openLabel, title, hint, label, action, reason, setReason, error, busy, onGo }: { icon: typeof SkipForward; open: string; title: string; hint: string; label: string; action: string; reason: string; setReason: (s: string) => void; error?: string; busy: boolean; onGo: () => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!open) return <button type="button" className="btn btn-ghost cap-skip-open" onClick={() => setOpen(true)}><Icon size={20} aria-hidden /> {openLabel}</button>;
  return (
    <section className="cap-skip" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>{title}</h3>
      <p className="hint">{hint}</p>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} className="textarea" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={error ? true : undefined} />
        {error && <span className="error" role="alert">{error}</span>}
      </div>
      <BigAction tone="secondary" icon={Icon} busy={busy} onClick={onGo}>{action}</BigAction>
    </section>
  );
}

function PostponePart({ busy, onGo }: { busy: boolean; onGo: (reason: string) => void }) {
  const t = useT();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  return (
    <ReasonPart icon={CalendarClock} open={t('today.postpone.open')} title={t('today.postpone')} hint={t('today.postpone.hint')} label={t('today.postpone.reason')} action={t('today.postpone')} reason={reason} setReason={(s) => { setReason(s); setError(undefined); }} error={error} busy={busy}
      onGo={() => (reason.trim().length < 3 ? setError(t('capture.skip.missing')) : onGo(reason.trim()))} />
  );
}

function savedMessage(t: T, lang: Lang, form: CaptureForm, def: TemplateDefinition, e: Entry, corrected: boolean) {
  const where = [form.texts.name ?? form.templateName, e.equipmentName].filter(Boolean).join(', ');
  const tf = def.fields.find((f) => f.type === 'temperature' && typeof e.values[f.key] === 'number');
  const value = tf ? `, ${numberText(e.values[tf.key] as number, '°C', lang)}` : '';
  const verdict = e.outcome === 'ok' ? t('today.saved.ok') : t('today.saved.deviation');
  return `${t(corrected ? 'today.corrected' : 'today.saved', { what: `${where}${value}`, verdict })}${e.late ? ` (${t('today.late')})` : ''}`;
}

