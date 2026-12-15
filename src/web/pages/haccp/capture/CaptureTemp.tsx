import { useId } from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import type { ResolvedLimit } from '../../../../shared/haccp/fields.ts';
import { tempState } from '../../../components/kit/TemperatureInput.tsx';
import { Values } from '../../../components/kit/Values.tsx';
import { useLang, useT } from '../../../i18n/index.ts';
import { limitText } from './today.ts';

/**
 * The kit's temperature entry (same classes and behaviour as kit/TemperatureInput) with words in the capture language
 * and its values as left-to-right islands, so "−18 °C" is never reordered on Arabic screens.
 */
export function CaptureTemp({ label, value, onChange, limit, unit = '°C', autoFocus, compact }: { label: string; value: string; onChange: (v: string) => void; limit?: ResolvedLimit; unit?: string; autoFocus?: boolean; compact?: boolean }) {
  const id = useId();
  const t = useT();
  const lang = useLang();
  const state = tempState(value, limit?.min ?? undefined, limit?.max ?? undefined);
  const flip = () => onChange(value.trim().startsWith('-') ? value.trim().slice(1) : `-${value.trim()}`);
  const lt = limit ? limitText(limit, t, lang) : '';
  return (
    <div className="kit-temp" data-state={state} data-compact={compact || undefined}>
      <label htmlFor={id} className="kit-temp-label">{label}</label>
      <div className="kit-temp-row" dir="ltr">
        <button type="button" className="kit-temp-sign" onClick={flip} aria-label={t('field.sign')}>±</button>
        <div className="kit-temp-box">
          <input id={id} className="kit-temp-input" inputMode="decimal" autoComplete="off" enterKeyHint="done" value={value} autoFocus={autoFocus} aria-invalid={state === 'out' || state === 'invalid' ? true : undefined} aria-describedby={`${id}-limit ${id}-state`} onChange={(e) => onChange(e.target.value)} />
          <span className="kit-temp-unit" aria-hidden>{unit}</span>
        </div>
      </div>
      {lt && <p id={`${id}-limit`} className="kit-temp-limit"><Values text={t('field.limit', { limit: lt })} /></p>}
      <p id={`${id}-state`} className="kit-temp-state" aria-live="polite">
        {state === 'in' && <><CircleCheck size={22} aria-hidden /> {t('field.temp.in')}</>}
        {state === 'out' && <><TriangleAlert size={22} aria-hidden /> {t('field.temp.out')}</>}
        {state === 'invalid' && <><TriangleAlert size={22} aria-hidden /> {t('capture.numberOnly')}</>}
      </p>
    </div>
  );
}
