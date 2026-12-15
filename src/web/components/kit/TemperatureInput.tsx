import { useId } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { parseTemp, temp } from './status.ts';
import { Values } from './Values.tsx';
import { useText, useUiLang, type Tx } from '../../lang/index.ts';
import type { UiLang } from '../../../shared/lang.ts';

export type TempState = 'empty' | 'invalid' | 'in' | 'out';

/** Where a typed value stands against its limits (inclusive). Exported for tests and for the parent's save logic. */
export function tempState(value: string, min?: number, max?: number): TempState {
  if (!value.trim()) return 'empty';
  const n = parseTemp(value);
  if (n === null) return 'invalid';
  return (min !== undefined && n < min) || (max !== undefined && n > max) ? 'out' : 'in';
}

const limitText = (tx: Tx, lang: UiLang, min?: number, max?: number, unit = '°C') =>
  min !== undefined && max !== undefined
    ? tx('kit.temp.between', { min: temp(min, unit, lang), max: temp(max, unit, lang) })
    : max !== undefined
      ? tx('kit.temp.max', { value: temp(max, unit, lang) })
      : min !== undefined
        ? tx('kit.temp.min', { value: temp(min, unit, lang) })
        : '';

interface Props {
  label: string;
  /** The raw text as typed ("4,5"); the parent parses it with parseTemp when saving. */
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  unit?: string;
  autoFocus?: boolean;
}

/**
 * Large temperature entry for a number pad: unit and limit always visible, and a word for in or out of range.
 * Phone number pads often lack a minus key, so a ± button flips the sign (freezers run at -18 °C).
 */
export function TemperatureInput({ label, value, onChange, min, max, unit = '°C', autoFocus }: Props) {
  const id = useId();
  const tx = useText();
  const { lang } = useUiLang();
  const state = tempState(value, min, max);
  const limit = limitText(tx, lang, min, max, unit);
  const flip = () => onChange(value.trim().startsWith('-') ? value.trim().slice(1) : `-${value.trim()}`);
  return (
    <div className="kit-temp" data-state={state}>
      <label htmlFor={id} className="kit-temp-label">{label}</label>
      <div className="kit-temp-row">
        <button type="button" className="kit-temp-sign" onClick={flip} aria-label={tx('kit.temp.sign')}>±</button>
        <div className="kit-temp-box">
          <input
            id={id}
            className="kit-temp-input"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="done"
            value={value}
            autoFocus={autoFocus}
            aria-invalid={state === 'out' || state === 'invalid' ? true : undefined}
            aria-describedby={`${id}-limit ${id}-state`}
            onChange={(e) => onChange(e.target.value)}
          />
          <span className="kit-temp-unit" aria-hidden>{unit}</span>
        </div>
      </div>
      {limit && <p id={`${id}-limit`} className="kit-temp-limit">{tx('kit.temp.limit')} <Values text={limit} /></p>}
      <p id={`${id}-state`} className="kit-temp-state" aria-live="polite">
        {state === 'in' && <><CircleCheck size={22} aria-hidden /> {tx('kit.temp.in')}</>}
        {state === 'out' && <><TriangleAlert size={22} aria-hidden /> {tx('kit.temp.out')}</>}
        {state === 'invalid' && <><TriangleAlert size={22} aria-hidden /> {tx('kit.temp.invalid')}</>}
      </p>
    </div>
  );
}
