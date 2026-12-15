import { useId } from 'react';
import { StatusPill } from './StatusPill.tsx';
import { useText } from '../../lang/index.ts';

export interface Deviation {
  /** What was wrong, e.g. "Kühlraum 1 bei 9 °C". */
  problem: string;
  /** What was done about it (corrective action), e.g. "Ware umgelagert, Techniker gerufen". */
  action: string;
}

/** A deviation and its corrective action, the two things an inspector looks for. Both fields are required. */
export function DeviationNote({ value, onChange, measured, errors }: { value: Deviation; onChange: (v: Deviation) => void; measured?: string; errors?: Partial<Record<keyof Deviation, string>> }) {
  const id = useId();
  const tx = useText();
  return (
    <section className="kit-deviation" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}><StatusPill status="deviation" label={measured ? tx('kit.deviation.measured', { value: measured }) : undefined} /></h3>
      {(['problem', 'action'] as const).map((k) => (
        <div className="field" key={k}>
          <label htmlFor={`${id}-${k}`}>{tx(k === 'problem' ? 'kit.deviation.problem' : 'kit.deviation.action')}</label>
          <textarea id={`${id}-${k}`} className="textarea" value={value[k]} required aria-invalid={errors?.[k] ? true : undefined} aria-describedby={errors?.[k] ? `${id}-${k}-e` : undefined} onChange={(e) => onChange({ ...value, [k]: e.target.value })} />
          {errors?.[k] && <span id={`${id}-${k}-e`} className="error" role="alert">{errors[k]}</span>}
        </div>
      ))}
    </section>
  );
}
