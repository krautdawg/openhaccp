import { useId, useState } from 'react';
import { Camera, Clock, Info, RotateCcw, Undo2 } from 'lucide-react';
import type { Field, ResolvedLimit } from '../../../../shared/haccp/fields.ts';
import { SignaturePad } from '../../../components/SignaturePad.tsx';
import { YesNo } from '../../../components/kit/YesNo.tsx';
import { parseTemp } from '../../../components/kit/status.ts';
import { useLang, useT } from '../../../i18n/index.ts';
import { uploadFile } from '../../../lib/api.ts';
import { CaptureTemp } from './CaptureTemp.tsx';
import { problemText } from './lang.ts';

/** "Trifft nicht zu" with its reason (fields with allowNa). */
export type NaRaw = { na: true; reason: string };
/** Raw input state per field: text as typed, booleans, a chosen supplier, a file id, a signature data URL, n/a. */
export type Raw = string | boolean | { id: string; name: string } | NaRaw | null;

export const isNaRaw = (r: Raw | undefined): r is NaRaw => typeof r === 'object' && r !== null && 'na' in r;

export const nowHHMM = () => new Date().toTimeString().slice(0, 5);
export const todayISO = () => new Intl.DateTimeFormat('en-CA').format(new Date());

/** The raw value as the API wants it; undefined = leave the field out (never null). */
export function toApi(f: Field, raw: Raw | undefined): number | boolean | string | { id: string; name: string } | NaRaw | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (isNaRaw(raw)) return { na: true, reason: raw.reason.trim() };
  if (f.type === 'temperature' || f.type === 'number') return typeof raw === 'string' ? (parseTemp(raw) ?? undefined) : undefined;
  if (f.type === 'yes_no') return typeof raw === 'boolean' ? raw : undefined;
  if (typeof raw === 'string') return f.type === 'text' ? raw.trim() || undefined : raw;
  return raw;
}

interface Props {
  field: Field;
  value: Raw | undefined;
  onChange: (v: Raw) => void;
  limit?: ResolvedLimit;
  error?: string;
  templateId: string;
  autoFocus?: boolean;
  /** Active suppliers, for a choice field with source suppliers. */
  suppliers?: { id: string; name: string }[];
}

/** One input per field type, sized for a gloved thumb; "trifft nicht zu" for fields that allow it. */
export function FieldInput(props: Props) {
  const { field: f, value, onChange, error } = props;
  const t = useT();
  const id = useId();
  if (f.type === 'heading') return <h3 className="cap-heading">{f.label}</h3>;
  if (f.type === 'info') return <p className="cap-info"><Info size={20} aria-hidden /><span><strong>{f.label}</strong> {f.text}</span></p>;
  if (!f.allowNa) return <ValueInput {...props} />;
  if (isNaRaw(value)) {
    return (
      <div className="field cap-field cap-na">
        <span className="label">{f.label}: {t('field.na')}</span>
        <label htmlFor={id}>{t('field.na.reason')}</label>
        <input id={id} className="input cap-input" maxLength={200} value={value.reason} onChange={(e) => onChange({ na: true, reason: e.target.value })} aria-invalid={error ? true : undefined} autoFocus />
        {error && <span className="error" role="alert">{error}</span>}
        <button type="button" className="btn btn-ghost cap-na-btn" onClick={() => onChange(null)}><Undo2 size={20} aria-hidden /> {t('field.na.undo')}</button>
      </div>
    );
  }
  return (
    <div className="cap-na-wrap">
      <ValueInput {...props} />
      <button type="button" className="btn btn-ghost cap-na-btn" onClick={() => onChange({ na: true, reason: '' })}>{t('field.na')}</button>
    </div>
  );
}

function ValueInput({ field: f, value, onChange, limit, error, templateId, autoFocus, suppliers }: Props) {
  const id = useId();
  const t = useT();
  const optional = f.required ? '' : t('field.optional');
  const err = error && <span className="error" role="alert">{error}</span>;
  const help = f.help && <span className="hint">{f.help}</span>;
  const basis = limit && <p className="cap-basis">{t('capture.basis', { basis: '' })}<a href={limit.sourceUrl} target="_blank" rel="noreferrer">{limit.basis}</a></p>;
  const text = typeof value === 'string' ? value : '';

  switch (f.type) {
    case 'temperature':
    case 'number':
      return (
        <div className="cap-field">
          <CaptureTemp label={f.label + optional} value={text} onChange={onChange} limit={limit} unit={f.type === 'number' ? f.unit : '°C'} autoFocus={autoFocus} />
          {help}
          {basis}
          {err}
        </div>
      );
    case 'yes_no':
      return (
        <div className="cap-field">
          <YesNo question={f.label + optional} value={typeof value === 'boolean' ? value : null} onChange={onChange} yes={t('field.yes')} no={t('field.no')} />
          {help}
          {err}
        </div>
      );
    case 'choice':
      return <ChoiceInput field={f} value={value} onChange={onChange} error={error} suppliers={suppliers ?? []} />;
    case 'text':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional}</label>
          {(f.maxLength ?? 2000) > 120 ? (
            <textarea id={id} className="textarea" maxLength={f.maxLength ?? 2000} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          ) : (
            <input id={id} className="input cap-input" maxLength={f.maxLength} autoComplete="off" value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          )}
          {help}
          {err}
        </div>
      );
    case 'time':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional}</label>
          <div className="cap-row">
            <input id={id} type="time" dir="ltr" className="input cap-input cap-time" value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
            <button type="button" className="btn cap-now" onClick={() => onChange(nowHHMM())}><Clock size={20} aria-hidden /> {t('field.now')}</button>
          </div>
          {help}
          {err}
        </div>
      );
    case 'date':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional}</label>
          <input id={id} type="date" dir="ltr" className="input cap-input" value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          {help}
          {err}
        </div>
      );
    case 'photo':
      return <PhotoInput label={f.label + optional} value={value} onChange={onChange} error={error} templateId={templateId} />;
    case 'signature':
      return (
        <div className="cap-field">
          <SignaturePad label={f.label} required={f.required} error={error} onChange={(png) => onChange(png)} />
          {help}
        </div>
      );
    default:
      return null;
  }
}

function ChoiceInput({ field: f, value, onChange, error, suppliers }: { field: Extract<Field, { type: 'choice' }>; value: Raw | undefined; onChange: (v: Raw) => void; error?: string; suppliers: { id: string; name: string }[] }) {
  const id = useId();
  const t = useT();
  const options = f.source === 'suppliers' ? suppliers.map((s) => ({ key: s.id, label: s.name, ref: s })) : (f.options ?? []).map((o) => ({ key: o.key, label: o.label, ref: undefined }));
  const chosen = typeof value === 'string' ? value : value && typeof value === 'object' && 'id' in value ? value.id : null;
  return (
    <fieldset className="cap-field cap-choice">
      <legend>{f.label}{f.required ? '' : t('field.optional')}</legend>
      {f.help && <span className="hint">{f.help}</span>}
      {options.length === 0 ? (
        <p className="hint">{t('field.noSuppliers')}</p>
      ) : (
        <div className="cap-choice-list">
          {options.map((o) => (
            <label key={o.key}>
              <input type="radio" name={id} checked={chosen === o.key} onChange={() => onChange(o.ref ?? o.key)} />
              {o.label}
            </label>
          ))}
        </div>
      )}
      {error && <span className="error" role="alert">{error}</span>}
    </fieldset>
  );
}

/** Takes a photo and uploads it at once; the value is the file id. Also used for the photo of a deviation. */
export function PhotoInput({ label, value, onChange, error, templateId }: { label: string; value: Raw | undefined; onChange: (v: string) => void; error?: string; templateId: string }) {
  const id = useId();
  const t = useT();
  const lang = useLang();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      const up = await uploadFile<{ id: string }>('/checks/files', file, { purpose: 'photo', templateId });
      setPreview(URL.createObjectURL(file));
      onChange(up.id);
    } catch (err) {
      const p = problemText(err, t, lang);
      setProblem(p.code === 'network' ? t('field.photo.failed') : p.text);
    } finally {
      setBusy(false);
    }
  }
  const has = !!preview && !!value;
  return (
    <div className="field cap-field">
      <span className="label" id={`${id}-l`}>{label}</span>
      {has ? <img className="cap-photo" src={preview} alt={label} /> : null}
      <label className="btn cap-photo-btn" aria-busy={busy || undefined}>
        {has ? <RotateCcw size={20} aria-hidden /> : <Camera size={20} aria-hidden />}
        {busy ? t('field.photo.uploading') : has ? t('field.photo.other') : t('field.photo.take')}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" capture="environment" aria-labelledby={`${id}-l`} disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      {(problem || error) && <span className="error" role="alert">{problem ?? error}</span>}
    </div>
  );
}
