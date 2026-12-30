import { useRef, useState } from 'react';
import { Bold } from 'lucide-react';
import { useText } from '../../../lang/index.ts';
import { Control } from './common.tsx';
import { edit, pieces, toggle, type Marked } from './marks.ts';

/** Label text with its highlights: type the text, then tap the words that name an allergen. */
export function MarkEditor({ id, label, hint, value, onChange, error, long }: { id: string; label: string; hint: string; value: Marked; onChange: (m: Marked) => void; error?: string; long?: boolean }) {
  const tx = useText();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState<[number, number]>([0, 0]);
  const track = () => { const f = field.current; if (f) setSelection([f.selectionStart ?? 0, f.selectionEnd ?? 0]); };
  const words = pieces(value);
  return (
    <div className="lab-marks">
      <Control id={id} label={label} hint={hint} error={error}>
        {(p) => {
          const props = { ...p, ref: field, value: value.text, onSelect: track, maxLength: long ? 1400 : 280, lang: 'de', autoComplete: 'off', onChange: (e: { target: { value: string } }) => onChange(edit(value, e.target.value)) };
          return long ? <textarea className="input textarea" {...props} /> : <input className="input" {...props} />;
        }}
      </Control>
      {words.length > 0 && (
        <div className="lab-words" role="group" aria-label={tx('haccp.lab.mark.group', { label })}>
          <span className="lab-words-hint">{tx('haccp.lab.mark.hint')}</span>
          <span className="lab-words-row" lang="de">
            {words.map((w, i) => <button key={i} type="button" aria-pressed={w.bold} data-joined={i > 0 && words[i - 1]!.to === w.from ? true : undefined} onClick={() => onChange(toggle(value, w.from, w.to))}>{w.text}</button>)}
          </span>
          {selection[0] < selection[1] && selection[1] <= value.text.length && (
            <button type="button" className="btn" onClick={() => { onChange(toggle(value, ...selection)); setSelection([0, 0]); }}>
              <Bold size={18} aria-hidden /> {tx('haccp.lab.mark.selection', { text: value.text.slice(...selection).trim() })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
