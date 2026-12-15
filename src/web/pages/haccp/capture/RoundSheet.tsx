import { useMemo, useRef, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Check, TriangleAlert } from 'lucide-react';
import type { CaptureForm, DueView } from '../../../../shared/haccp/checks.ts';
import { evaluate } from '../../../../shared/haccp/evaluate.ts';
import { applyTexts } from '../../../../shared/haccp/i18n.ts';
import { Sheet } from '../../../components/Sheet.tsx';
import { BigAction } from '../../../components/kit/BigAction.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { parseTemp } from '../../../components/kit/status.ts';
import { useLang, useT } from '../../../i18n/index.ts';
import { loadCaptureForm, submitEntry, type PerformerPin } from '../../../offline/index.ts';
import { CaptureTemp } from './CaptureTemp.tsx';
import { problemText } from './lang.ts';
import { PerformerStep } from './PerformerStep.tsx';

interface Row {
  value: string;
  action: { key?: string; text: string };
  error?: string;
  saved?: boolean;
}

/**
 * A round (spec check-capture, "Sammelerfassung"): every open unit of one template on one page, one measurement each,
 * judged while typing; a row with a deviation asks for its action in the same row. Name and PIN once at the end; each
 * row becomes its own entry. Rows left empty stay open on Heute.
 */
export function RoundSheet({ templateName, dues, station, onClose, onSaved }: { templateName: string; dues: DueView[]; station: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const t = useT();
  const lang = useLang();
  const forms = useQueries({ queries: dues.map((d) => ({ queryKey: ['capture-form', d.templateId, d.equipmentId, lang], queryFn: () => loadCaptureForm(d.templateId, d.equipmentId, lang) })) });
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(dues.map((d) => [d.id, { value: '', action: { text: '' } }])));
  const [step, setStep] = useState<'rows' | 'who'>('rows');
  const [busy, setBusy] = useState(false);
  const [pinProblem, setPinProblem] = useState<{ text: string; locked?: boolean } | null>(null);
  const performedAt = useRef<Record<string, string>>({});
  const loaded = forms.every((f) => f.data);
  const first = forms[0]?.data as CaptureForm | undefined;
  const fieldKey = dues[0]?.limits[0]?.field;
  const label = first && fieldKey ? (applyTexts(first.definition, first.texts).fields.find((f) => f.key === fieldKey)?.label ?? fieldKey) : '';

  const judged = useMemo(() => dues.map((d, i) => {
    const form = forms[i]?.data;
    const row = rows[d.id]!;
    const n = parseTemp(row.value);
    if (!form || !fieldKey || n === null) return { due: d, form, deviation: false, n };
    const ev = evaluate(form.definition, Object.fromEntries(form.limits.map((l) => [l.field, l])), { [fieldKey]: n });
    return { due: d, form, deviation: ev.checks.some((c) => c.field === fieldKey && !c.ok), n };
  }), [dues, forms, rows, fieldKey]);

  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id]!, ...patch, error: undefined } }));
  const filled = judged.filter((j) => j.n !== null && !rows[j.due.id]!.saved);

  function check() {
    let ok = filled.length > 0;
    for (const j of filled) {
      const r = rows[j.due.id]!;
      if (j.deviation && !r.action.key && !r.action.text.trim()) {
        ok = false;
        setRows((all) => ({ ...all, [j.due.id]: { ...all[j.due.id]!, error: t('capture.action.missing') } }));
      }
    }
    return ok;
  }

  async function save(performer?: PerformerPin) {
    if (step === 'rows' && !check()) return;
    if (station && !performer) return setStep('who');
    setBusy(true);
    setPinProblem(null);
    let saved = 0;
    let failed = 0;
    for (const j of filled) {
      const r = rows[j.due.id]!;
      performedAt.current[j.due.id] ??= new Date().toISOString();
      try {
        const correctiveAction = j.deviation ? { ...(r.action.key ? { key: r.action.key } : {}), ...(r.action.text.trim() ? { text: r.action.text.trim() } : {}) } : undefined;
        await submitEntry({ templateId: j.due.templateId, equipmentId: j.due.equipmentId, dueId: j.due.id, performedAt: performedAt.current[j.due.id]!, values: { [fieldKey!]: j.n! }, correctiveAction }, { performer });
        saved++;
        setRows((all) => ({ ...all, [j.due.id]: { ...all[j.due.id]!, saved: true } }));
      } catch (err) {
        const p = problemText(err, t, lang);
        if (p.code === 'pin-invalid' || p.code === 'pin-locked' || p.code === 'pin-missing') {
          setPinProblem({ text: p.text, locked: p.code !== 'pin-invalid' });
          setBusy(false);
          return;
        }
        failed++;
        delete performedAt.current[j.due.id];
        setRows((all) => ({ ...all, [j.due.id]: { ...all[j.due.id]!, error: p.text } }));
      }
    }
    setBusy(false);
    setStep('rows');
    // A row that failed stays here with its message; the others are done.
    if (!failed) onSaved(t('round.saved', { count: saved }));
  }

  return (
    <Sheet title={t('round.title', { template: templateName })} open onClose={onClose}>
      {step === 'who' ? (
        <PerformerStep busy={busy} problem={pinProblem} onPin={(p) => void save(p)} />
      ) : !loaded ? (
        <p className="hint" aria-live="polite">{t('capture.loading')}</p>
      ) : (
        <div className="cap">
          <p className="cap-lede">{t('round.hint')}</p>
          <ol className="cap-round">
            {judged.map((j) => {
              const r = rows[j.due.id]!;
              const actions = j.form ? applyTexts(j.form.definition, j.form.texts).correctiveActions : [];
              return (
                <li key={j.due.id} data-deviation={j.deviation || undefined} data-saved={r.saved || undefined}>
                  <h3 className="cap-round-unit">{j.due.equipmentName}</h3>
                  {r.saved ? (
                    <StatusPill status="done" label={t('status.done')} />
                  ) : (
                    <>
                      <CaptureTemp compact label={label} value={r.value} onChange={(v) => set(j.due.id, { value: v })} limit={j.form?.limits.find((l) => l.field === fieldKey)} />
                      {j.deviation && (
                        <div className="cap-round-action">
                          <label htmlFor={`act-${j.due.id}`}><TriangleAlert size={18} aria-hidden /> {t('capture.action.question')}</label>
                          <select id={`act-${j.due.id}`} className="input cap-input" value={r.action.key ?? ''} onChange={(e) => set(j.due.id, { action: { ...r.action, key: e.target.value || undefined } })}>
                            <option value="">{t('round.action.own')}</option>
                            {actions.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                          </select>
                          {!r.action.key && <input className="input cap-input" aria-label={t('capture.action.own')} value={r.action.text} maxLength={1000} onChange={(e) => set(j.due.id, { action: { ...r.action, text: e.target.value } })} />}
                        </div>
                      )}
                    </>
                  )}
                  {r.error && <span className="error" role="alert">{r.error}</span>}
                </li>
              );
            })}
          </ol>
          <div className="cap-save">
            <BigAction tone="primary" icon={Check} busy={busy} disabled={filled.length === 0} onClick={() => void save()} sub={station ? t('capture.thenPin') : t('round.count', { count: filled.length, total: dues.length })}>
              {t('round.save')}
            </BigAction>
          </div>
        </div>
      )}
    </Sheet>
  );
}
