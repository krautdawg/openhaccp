import { useId } from 'react';
import { Check, X } from 'lucide-react';
import { useText } from '../../lang/index.ts';

interface Props {
  question: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  /** Which answer needs a reason (usually the bad one); undefined asks for none. */
  reasonOn?: boolean;
  reason?: string;
  onReasonChange?: (reason: string) => void;
  reasonLabel?: string;
  yes?: string;
  no?: string;
}

/** Two large choices (native radios, so keyboard and screen readers work) and an optional reason field. */
export function YesNo({ question, value, onChange, reasonOn, reason = '', onReasonChange, reasonLabel, yes, no }: Props) {
  const id = useId();
  const tx = useText();
  const needsReason = reasonOn !== undefined && value === reasonOn && onReasonChange;
  return (
    <fieldset className="kit-yesno">
      <legend>{question}</legend>
      <div className="kit-yesno-row">
        <label data-answer="yes">
          <input type="radio" name={id} checked={value === true} onChange={() => onChange(true)} />
          <Check size={24} strokeWidth={2.5} aria-hidden />{yes ?? tx('kit.yes')}
        </label>
        <label data-answer="no">
          <input type="radio" name={id} checked={value === false} onChange={() => onChange(false)} />
          <X size={24} strokeWidth={2.5} aria-hidden />{no ?? tx('kit.no')}
        </label>
      </div>
      {needsReason && (
        <div className="field">
          <label htmlFor={`${id}-reason`}>{reasonLabel ?? tx('kit.reason')}</label>
          <textarea id={`${id}-reason`} className="textarea" value={reason} onChange={(e) => onReasonChange(e.target.value)} />
        </div>
      )}
    </fieldset>
  );
}
