import { STATUS, clock, type CheckStatus } from './status.ts';
import { useText } from '../../lang/index.ts';

export interface DayStripItem {
  id: string;
  title: string;
  due: Date;
  status: CheckStatus;
}

/**
 * Today's checks as stubs on a rail, in time order: a compact progress strip for the top of a page.
 * Each stub carries its time, its status icon and (for screen readers and on hover) its title and status word.
 */
export function DayStrip({ items, onSelect }: { items: DayStripItem[]; onSelect?: (id: string) => void }) {
  const tx = useText();
  const sorted = [...items].sort((a, b) => a.due.getTime() - b.due.getTime());
  const settled = sorted.filter((i) => i.status === 'done' || i.status === 'ok' || i.status === 'deviation').length;
  // The done count stays bold inside the one catalog sentence.
  const [before, after] = tx('kit.day.count', { done: '\u0000', total: sorted.length }).split('\u0000');
  return (
    <section className="kit-day" aria-label={tx('kit.day.label')}>
      <p className="kit-day-count">{before}<strong>{settled}</strong>{after}</p>
      <ol className="kit-day-rail">
        {sorted.map((i) => {
          const { key, icon: Icon } = STATUS[i.status];
          const word = tx(key);
          const body = <><bdi className="kit-day-time" dir="ltr">{clock(i.due)}</bdi><Icon size={18} strokeWidth={2.5} aria-hidden /><span className="sr-only">{i.title}: {word}</span></>;
          return (
            <li key={i.id} data-s={i.status} title={`${clock(i.due)} ${i.title}: ${word}`}>
              {onSelect ? <button type="button" onClick={() => onSelect(i.id)}>{body}</button> : <span>{body}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
