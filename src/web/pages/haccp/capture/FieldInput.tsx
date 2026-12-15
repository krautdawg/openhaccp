import { useId, useState } from 'react';
import { Camera, Clock, RotateCcw } from 'lucide-react';
import type { Field, ResolvedLimit } from '../../../../shared/haccp/fields.ts';
import { SignaturePad } from '../../../components/SignaturePad.tsx';
import { TemperatureInput } from '../../../components/kit/TemperatureInput.tsx';
import { YesNo } from '../../../components/kit/YesNo.tsx';
import { parseTemp } from '../../../components/kit/status.ts';
import { ApiError, uploadFile } from '../../../lib/api.ts';

/** Raw input state per field: text as typed, booleans, a chosen supplier, an uploaded file id, a signature data URL. */
export type Raw = string | boolean | { id: string; name: string } | null;

export const nowHHMM = () => new Date().toTimeString().slice(0, 5);
export const todayISO = () => new Intl.DateTimeFormat('en-CA').format(new Date());

/** The raw value as the API wants it; undefined = leave the field out (never null). */
export function toApi(f: Field, raw: Raw | undefined): number | boolean | string | { id: string; name: string } | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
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

const optional = (f: Field) => (f.required ? '' : ' (freiwillig)');

/** One input per field type, sized for a gloved thumb. */
export function FieldInput({ field: f, value, onChange, limit, error, templateId, autoFocus, suppliers }: Props) {
  const id = useId();
  const err = error && <span className="error" role="alert">{error}</span>;
  const help = f.help && <span className="hint">{f.help}</span>;
  const basis = limit && <p className="cap-basis">Grundlage: <a href={limit.sourceUrl} target="_blank" rel="noreferrer">{limit.basis}</a></p>;

  switch (f.type) {
    case 'temperature':
    case 'number':
      return (
        <div className="cap-field">
          <TemperatureInput label={f.label + optional(f)} value={typeof value === 'string' ? value : ''} onChange={onChange} min={limit?.min ?? undefined} max={limit?.max ?? undefined} unit={f.type === 'number' ? f.unit : '°C'} autoFocus={autoFocus} />
          {help}
          {basis}
          {err}
        </div>
      );
    case 'yes_no':
      return (
        <div className="cap-field">
          <YesNo question={f.label + optional(f)} value={typeof value === 'boolean' ? value : null} onChange={onChange} />
          {help}
          {err}
        </div>
      );
    case 'choice':
      return <ChoiceInput field={f} value={value} onChange={onChange} error={error} suppliers={suppliers ?? []} />;
    case 'text':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional(f)}</label>
          {(f.maxLength ?? 2000) > 120 ? (
            <textarea id={id} className="textarea" maxLength={f.maxLength ?? 2000} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          ) : (
            <input id={id} className="input cap-input" maxLength={f.maxLength} autoComplete="off" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          )}
          {help}
          {err}
        </div>
      );
    case 'time':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional(f)}</label>
          <div className="cap-row">
            <input id={id} type="time" className="input cap-input cap-time" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
            <button type="button" className="btn cap-now" onClick={() => onChange(nowHHMM())}><Clock size={20} aria-hidden /> Jetzt</button>
          </div>
          {help}
          {err}
        </div>
      );
    case 'date':
      return (
        <div className="field cap-field">
          <label htmlFor={id}>{f.label}{optional(f)}</label>
          <input id={id} type="date" className="input cap-input" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
          {help}
          {err}
        </div>
      );
    case 'photo':
      return <PhotoInput field={f} value={value} onChange={onChange} error={error} templateId={templateId} />;
    case 'signature':
      return (
        <div className="cap-field">
          <SignaturePad label={f.label} required={f.required} error={error} onChange={(png) => onChange(png)} />
          {help}
        </div>
      );
  }
}

function ChoiceInput({ field: f, value, onChange, error, suppliers }: { field: Extract<Field, { type: 'choice' }>; value: Raw | undefined; onChange: (v: Raw) => void; error?: string; suppliers: { id: string; name: string }[] }) {
  const id = useId();
  const options = f.source === 'suppliers' ? suppliers.map((s) => ({ key: s.id, label: s.name, ref: s })) : (f.options ?? []).map((o) => ({ key: o.key, label: o.label, ref: undefined }));
  const chosen = typeof value === 'string' ? value : value && typeof value === 'object' ? value.id : null;
  return (
    <fieldset className="cap-field cap-choice">
      <legend>{f.label}{optional(f)}</legend>
      {f.help && <span className="hint">{f.help}</span>}
      {options.length === 0 ? (
        <p className="hint">Noch keine Lieferanten angelegt. Die Küchenleitung trägt sie unter Lieferanten ein.</p>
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

function PhotoInput({ field: f, value, onChange, error, templateId }: { field: Field; value: Raw | undefined; onChange: (v: Raw) => void; error?: string; templateId: string }) {
  const id = useId();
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
      setProblem(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : 'Das Foto ließ sich nicht hochladen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="field cap-field">
      <span className="label" id={`${id}-l`}>{f.label}{optional(f)}</span>
      {preview && value ? <img className="cap-photo" src={preview} alt={`Foto: ${f.label}`} /> : null}
      <label className="btn cap-photo-btn" aria-busy={busy || undefined}>
        {preview && value ? <RotateCcw size={20} aria-hidden /> : <Camera size={20} aria-hidden />}
        {busy ? 'Foto wird hochgeladen …' : preview && value ? 'Anderes Foto' : 'Foto aufnehmen'}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" capture="environment" aria-labelledby={`${id}-l`} disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      {(problem || error) && <span className="error" role="alert">{problem ?? error}</span>}
    </div>
  );
}
