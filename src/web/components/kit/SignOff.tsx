import { useId } from 'react';
import { SignaturePad } from '../SignaturePad.tsx';
import { useText } from '../../lang/index.ts';

export interface SignOffValue {
  /** Name or initials of whoever did the check. */
  name: string;
  /** PNG data URL from the pad, or null. */
  signature: string | null;
}

/** Who did it: name or initials (required), and an optional handwritten signature on the existing SignaturePad. */
export function SignOff({ value, onChange, withSignature, error }: { value: SignOffValue; onChange: (v: SignOffValue) => void; withSignature?: boolean; error?: string }) {
  const id = useId();
  const tx = useText();
  return (
    <div className="kit-signoff">
      <div className="field">
        <label htmlFor={id}>{tx('kit.signOff.name')}</label>
        <input id={id} className="input kit-signoff-name" autoComplete="off" autoCapitalize="characters" value={value.name} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        {error && <span id={`${id}-error`} className="error" role="alert">{error}</span>}
      </div>
      {withSignature && <SignaturePad label={tx('kit.signOff.signature')} onChange={(signature) => onChange({ ...value, signature })} />}
    </div>
  );
}
