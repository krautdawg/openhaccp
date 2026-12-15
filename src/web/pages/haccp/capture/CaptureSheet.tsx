import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleCheck, SkipForward, TriangleAlert } from 'lucide-react';
import type { DueView, Entry } from '../../../../shared/haccp/checks.ts';
import type { Evaluation, Field, ResolvedLimit, TemplateDefinition } from '../../../../shared/haccp/fields.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { BigAction } from '../../../components/kit/BigAction.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { tempState } from '../../../components/kit/TemperatureInput.tsx';
import { ApiError, api, uploadFile } from '../../../lib/api.ts';
import { FieldInput, nowHHMM, toApi, todayISO, type Raw } from './FieldInput.tsx';
import { PerformerStep } from './PerformerStep.tsx';
import { dayIn, limitText } from './today.ts';

export type Target =
  | { kind: 'due'; due: DueView }
  | { kind: 'new'; templateId: string; title: string; scope: 'organization' | 'equipment'; equipment: { id: string; name: string }[] }
  | { kind: 'correct'; entryId: string; templateId: string; equipmentId: string | null; title: string };

interface CaptureForm {
  templateId: string;
  templateName: string;
  definition: TemplateDefinition;
  equipment: { id: string; name: string } | null;
  limits: ResolvedLimit[];
  suppliers: { id: string; name: string }[];
}

type Performer = { personId: string; pin: string };
type Step = 'form' | 'who' | 'skip';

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

/**
 * The capture panel: every field of the template, live feedback against the limits, the corrective action when a
 * limit is missed, and at a station the name and PIN step. Also used for a correction (reason required) and for
 * skipping a due with a reason.
 */
export function CaptureSheet({ target, station, canWrite, onClose, onSaved }: { target: Target; station: boolean; canWrite: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [equipmentId, setEquipmentId] = useState<string | null>(target.kind === 'due' ? target.due.equipmentId : target.kind === 'correct' ? target.equipmentId : target.scope === 'equipment' && target.equipment.length === 1 ? target.equipment[0]!.id : null);
  const templateId = target.kind === 'due' ? target.due.templateId : target.templateId;
  const needsUnit = target.kind === 'new' && target.scope === 'equipment' && !equipmentId;
  const form = useQuery({
    queryKey: ['capture-form', templateId, equipmentId],
    queryFn: () => api<CaptureForm>(`/checks/templates/${templateId}${equipmentId ? `?equipmentId=${equipmentId}` : ''}`),
    enabled: !needsUnit,
  });
  const title = target.kind === 'due' ? `${target.due.templateName}${target.due.equipmentName ? `: ${target.due.equipmentName}` : ''}` : target.title;

  return (
    <Sheet title={target.kind === 'correct' ? `Korrigieren: ${title}` : title} open onClose={onClose}>
      {needsUnit && target.kind === 'new' ? (
        <section aria-labelledby="cap-unit-h">
          <h3 id="cap-unit-h" className="cap-step-h">Welches Gerät?</h3>
          {target.equipment.length === 0 ? <p className="alert alert-warn">Dieser Vorlage ist noch kein Gerät zugeordnet. Die Küchenleitung ordnet Geräte im Plan zu.</p> : (
            <ul className="cap-units">
              {target.equipment.map((e) => <li key={e.id}><button type="button" className="cap-unit" onClick={() => setEquipmentId(e.id)}>{e.name}</button></li>)}
            </ul>
          )}
        </section>
      ) : form.isError ? (
        <p className="alert alert-error" role="alert">{form.error instanceof ApiError ? (form.error.problem.detail ?? form.error.problem.title) : 'Das Formular ließ sich nicht laden.'}</p>
      ) : !form.data ? (
        <p className="hint" aria-live="polite">Wird geladen …</p>
      ) : (
        <CaptureBody key={`${templateId}:${equipmentId}`} target={target} form={form.data} equipmentId={equipmentId} station={station} canWrite={canWrite} onSaved={onSaved} />
      )}
    </Sheet>
  );
}

function CaptureBody({ target, form, equipmentId, station, canWrite, onSaved }: { target: Target; form: CaptureForm; equipmentId: string | null; station: boolean; canWrite: boolean; onSaved: (message: string) => void }) {
  const def = form.definition;
  // Only templates with a duration rule (cooling, cook & chill) keep a device draft: their start is hours before the end.
  const draft = def.rules.length > 0 && target.kind !== 'correct' ? draftKey(form.templateId, equipmentId) : null;
  const [values, setValues] = useState<Record<string, Raw>>(() => initialValues(def, draft));
  const hadDraft = useRef(!!draft && !!localStorage.getItem(draft));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [action, setAction] = useState<{ key?: string; text: string }>({ text: '' });
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; detail?: string; doneEntryId?: string; link?: string } | null>(null);
  const [pinProblem, setPinProblem] = useState<{ text: string; locked?: boolean } | null>(null);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  // One measurement time per save attempt: a retry or a double tap sends the same body, so the same idempotency key.
  const performedAt = useRef<string | null>(null);
  // Which action the PIN step finishes: saving the entry or skipping the due.
  const pending = useRef<'save' | 'skip'>('save');
  const limits = useMemo(() => new Map(form.limits.map((l) => [l.field, l])), [form.limits]);

  const apiValues = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of def.fields) {
      const v = toApi(f, values[f.key]);
      if (v !== undefined && f.type !== 'signature') out[f.key] = v;
      if (f.type === 'signature' && typeof values[f.key] === 'string' && !String(values[f.key]).startsWith('data:')) out[f.key] = values[f.key];
    }
    return out;
  }, [def.fields, values]);

  // Live judgement by the server (duration rules, yes/no, choices); temperatures also judge themselves at once.
  useEffect(() => {
    if (draft) localStorage.setItem(draft, JSON.stringify(values));
    const t = setTimeout(() => {
      api<Evaluation>('/checks/evaluate', { method: 'POST', body: { templateId: form.templateId, equipmentId, values: apiValues } }).then(setEvaluation, () => setEvaluation(null));
    }, 300);
    return () => clearTimeout(t);
  }, [apiValues, draft, equipmentId, form.templateId, values]);

  const localOut = def.fields.some((f) => (f.type === 'temperature' || f.type === 'number') && limits.has(f.key) && tempState(typeof values[f.key] === 'string' ? (values[f.key] as string) : '', limits.get(f.key)!.min ?? undefined, limits.get(f.key)!.max ?? undefined) === 'out');
  const failed = evaluation?.checks.filter((c) => !c.ok) ?? [];
  const deviation = localOut || evaluation?.outcome === 'deviation';
  const actionMissing = deviation && !action.key && !action.text.trim();

  function setValue(k: string, v: Raw) {
    setValues((old) => ({ ...old, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
    setProblem(null);
  }

  function checkLocal() {
    const e: Record<string, string> = {};
    for (const f of def.fields) if (f.required && toApi(f, values[f.key]) === undefined) e[f.key] = 'Bitte ausfüllen.';
    for (const f of def.fields) if ((f.type === 'temperature' || f.type === 'number') && typeof values[f.key] === 'string' && values[f.key] !== '' && toApi(f, values[f.key]) === undefined) e[f.key] = 'Bitte nur eine Zahl eingeben, z. B. 4,5.';
    if (target.kind === 'correct' && reason.trim().length < 3) e._reason = 'Schreib kurz, warum Du korrigierst (mindestens 3 Zeichen).';
    if (actionMissing) e._action = 'Was hast Du sofort getan? Wähl eine Maßnahme oder schreib sie auf.';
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

  async function submit(performer?: Performer) {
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
      const correctiveAction = deviation ? (action.key ? { key: action.key, ...(action.text.trim() ? { text: action.text.trim() } : {}) } : { text: action.text.trim() }) : undefined;
      let entry: Entry;
      if (target.kind === 'correct') {
        entry = await api<Entry>(`/checks/entries/${target.entryId}/corrections`, { method: 'POST', body: { values: vals, reason: reason.trim(), correctiveAction, performer } });
      } else {
        performedAt.current ??= new Date().toISOString();
        entry = await api<Entry>('/checks/entries', { method: 'POST', body: { templateId: form.templateId, equipmentId, dueId: target.kind === 'due' ? target.due.id : undefined, performedAt: performedAt.current, values: vals, correctiveAction, performer } });
      }
      if (draft) localStorage.removeItem(draft);
      onSaved(savedMessage(form, entry, target.kind === 'correct'));
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  async function skip(performer?: Performer) {
    if (target.kind !== 'due') return;
    if (reason.trim().length < 3) {
      setErrors({ _reason: 'Schreib kurz, warum diese Kontrolle heute ausfällt (mindestens 3 Zeichen).' });
      return;
    }
    if (station && !performer) {
      pending.current = 'skip';
      setStep('who');
      return;
    }
    setBusy(true);
    try {
      await api(`/checks/due/${target.due.id}/skip`, { method: 'POST', body: { reason: reason.trim(), performer } });
      onSaved(`Übersprungen: ${target.due.templateName}${target.due.equipmentName ? `, ${target.due.equipmentName}` : ''}.`);
    } catch (err) {
      handle(err);
    } finally {
      setBusy(false);
    }
  }

  function handle(err: unknown) {
    if (!(err instanceof ApiError)) {
      setProblem({ text: 'Das hat nicht geklappt. Versuch es noch einmal.' });
      return;
    }
    const p = err.problem as ApiError['problem'] & { entryId?: string; link?: string };
    const type = p.type.split('/').pop();
    if (type === 'pin-invalid' || type === 'pin-locked' || type === 'pin-missing') {
      setPinProblem({ text: `${p.title} ${p.detail ?? ''}`.trim(), locked: type !== 'pin-invalid' });
      return;
    }
    if (type === 'corrective-action-required') {
      setStep('form');
      setErrors({ _action: 'Was hast Du sofort getan? Wähl eine Maßnahme oder schreib sie auf.' });
      return;
    }
    if (type === 'validation' && p.errors?.length) {
      setStep('form');
      setErrors(Object.fromEntries(p.errors.map((e) => [e.field.replace(/^values\./, ''), e.message])));
    }
    performedAt.current = null;
    setStep('form');
    setProblem({ text: p.title, detail: p.detail, doneEntryId: type === 'due-done' ? p.entryId : undefined, link: type === 'no-staff-person' ? '/team' : undefined });
  }

  if (step === 'who') {
    return <PerformerStep busy={busy} problem={pinProblem} onPin={(p) => void (pending.current === 'skip' ? skip(p) : submit(p))} />;
  }

  return (
    <div className="cap">
      {target.kind === 'due' && target.due.status === 'missed' && (
        <p className="alert alert-warn">Versäumt am {dayIn(target.due.dueOn)}. Du trägst jetzt nach: der Eintrag bekommt die jetzige Zeit und das Kennzeichen „nachgetragen“.</p>
      )}
      {target.kind === 'correct' && <p className="cap-lede">Gib die richtigen Werte ein. Der alte Eintrag bleibt im Protokoll sichtbar und wird als „korrigiert“ markiert.</p>}
      {def.intro && target.kind !== 'correct' && <p className="cap-lede">{def.intro}</p>}
      {hadDraft.current && <p className="alert alert-ok"><Check size={16} aria-hidden /> Deine Eingaben von vorhin sind auf diesem Gerät gemerkt.</p>}

      <div className="cap-fields">
        {def.fields.map((f: Field, i) => (
          <FieldInput key={f.key} field={f} value={values[f.key]} onChange={(v) => setValue(f.key, v)} limit={limits.get(f.key)} error={errors[f.key]} templateId={form.templateId} autoFocus={i === 0 && (f.type === 'temperature' || f.type === 'number')} suppliers={form.suppliers} />
        ))}
      </div>

      {draft && <p className="hint cap-draft">Du kannst das Fenster schließen und später fertig machen: Deine Eingaben bleiben auf diesem Gerät, bis Du speicherst.</p>}

      {def.rules.length > 0 && evaluation && (
        <ul className="cap-rules" aria-live="polite">
          {evaluation.checks.filter((c) => c.rule).map((c) => (
            <li key={c.field} data-ok={c.ok}>
              {c.ok ? <CircleCheck size={20} aria-hidden /> : <TriangleAlert size={20} aria-hidden />}
              <span><strong>{c.label}: {typeof c.value === 'number' ? `${c.value} Min.` : '–'}</strong> (höchstens {c.max} Min.) {c.ok ? 'Im Grenzwert' : 'Zu lang'}<small>Grundlage: {c.basis}</small></span>
            </li>
          ))}
        </ul>
      )}

      {deviation && (
        <section className="cap-action" aria-labelledby="cap-action-h">
          <h3 id="cap-action-h"><StatusPill status="deviation" label={failed.length ? `Abweichung: ${failed.map((c) => c.label).join(', ')}` : 'Abweichung'} /></h3>
          <p>Was hast Du sofort getan?</p>
          {def.correctiveActions.length > 0 && (
            <div className="cap-choice-list" role="radiogroup" aria-label="Sofortmaßnahme">
              {def.correctiveActions.map((a) => (
                <label key={a.key}>
                  <input type="radio" name="cap-action" checked={action.key === a.key} onChange={() => { setAction({ ...action, key: a.key }); setErrors((e) => ({ ...e, _action: '' })); }} />
                  {a.label}
                </label>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor="cap-action-text">{def.correctiveActions.length ? 'Oder in eigenen Worten (freiwillig, wenn oben gewählt)' : 'In eigenen Worten'}</label>
            <textarea id="cap-action-text" className="textarea" maxLength={1000} value={action.text} onChange={(e) => { setAction({ ...action, text: e.target.value }); setErrors((x) => ({ ...x, _action: '' })); }} />
          </div>
          {errors._action && <span className="error" role="alert">{errors._action}</span>}
        </section>
      )}

      {target.kind === 'correct' && (
        <div className="field">
          <label htmlFor="cap-reason">Warum korrigierst Du?</label>
          <textarea id="cap-reason" className="textarea" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={errors._reason ? true : undefined} />
          {errors._reason && <span className="error" role="alert">{errors._reason}</span>}
        </div>
      )}

      {problem && (
        <div className="alert alert-error" role="alert">
          <strong>{problem.text}</strong> {problem.detail}
          {problem.link && <> <Link to={problem.link}>Zu Team</Link></>}
          {problem.doneEntryId && <> <Link to={`/protokoll/${problem.doneEntryId}`}>Im Protokoll ansehen und korrigieren</Link></>}
        </div>
      )}

      {canWrite ? (
        <div className="cap-save">
          <BigAction tone={deviation ? 'danger' : 'primary'} icon={deviation ? TriangleAlert : Check} busy={busy} onClick={() => void submit()} sub={station ? 'Danach Name und PIN' : undefined}>
            {target.kind === 'correct' ? 'Korrektur speichern' : deviation ? 'Abweichung speichern' : 'Speichern'}
          </BigAction>
        </div>
      ) : (
        <p className="hint">Du kannst hier nur lesen.</p>
      )}

      {canWrite && target.kind === 'due' && <SkipPart reason={reason} setReason={setReason} error={errors._reason} busy={busy} onSkip={() => void skip()} />}
      {def.legalBasis && <p className="cap-basis cap-legal">Grundlage dieser Kontrolle: <a href={def.sourceUrl} target="_blank" rel="noreferrer">{def.legalBasis}</a></p>}
      {form.limits.length > 0 && target.kind !== 'correct' && <span className="sr-only">Grenzwerte: {form.limits.map(limitText).join(', ')}</span>}
    </div>
  );
}

function SkipPart({ reason, setReason, error, busy, onSkip }: { reason: string; setReason: (s: string) => void; error?: string; busy: boolean; onSkip: () => void }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn-ghost cap-skip-open" onClick={() => setOpen(true)}><SkipForward size={20} aria-hidden /> Heute nicht möglich? Überspringen</button>;
  return (
    <section className="cap-skip" aria-labelledby="cap-skip-h">
      <h3 id="cap-skip-h">Überspringen</h3>
      <p className="hint">Das steht mit Grund im Protokoll und im PDF, zum Beispiel „Gerät abgetaut und leer“.</p>
      <div className="field">
        <label htmlFor="cap-skip-reason">Grund</label>
        <textarea id="cap-skip-reason" className="textarea" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={error ? true : undefined} />
        {error && <span className="error" role="alert">{error}</span>}
      </div>
      <BigAction tone="secondary" icon={SkipForward} busy={busy} onClick={onSkip}>Überspringen</BigAction>
    </section>
  );
}

function savedMessage(form: CaptureForm, e: Entry, corrected: boolean) {
  const where = [form.templateName, e.equipmentName].filter(Boolean).join(', ');
  const t = form.definition.fields.find((f) => f.type === 'temperature' && typeof e.values[f.key] === 'number');
  const value = t ? `, ${(e.values[t.key] as number).toLocaleString('de-DE', { maximumFractionDigits: 1 })} °C` : '';
  const verdict = e.outcome === 'ok' ? 'in Ordnung' : 'Abweichung mit Maßnahme erfasst';
  return `${corrected ? 'Korrigiert' : 'Gespeichert'}: ${where}${value}, ${verdict}${e.late ? ', nachgetragen' : ''}.`;
}
