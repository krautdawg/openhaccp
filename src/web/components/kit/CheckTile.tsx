import { ChevronRight } from 'lucide-react';
import { DueBadge } from './DueBadge.tsx';
import { StatusPill } from './StatusPill.tsx';
import { clock, type CheckStatus } from './status.ts';

export interface CheckTileProps {
  title: string;
  /** Where or what, e.g. "Kühlraum 1" or "Fritteuse links". */
  place?: string;
  due: Date;
  status: CheckStatus;
  now: Date;
  /** Short result once recorded, e.g. "4,5 °C" or "Sauber". */
  result?: string;
  onOpen?: () => void;
}

/**
 * One due check as a ticket on the rail: due time large, title, place, status. The whole ticket is the button.
 * Done and in-order tickets stay visible (nothing disappears; it is stamped).
 */
export function CheckTile({ title, place, due, status, now, result, onOpen }: CheckTileProps) {
  const settled = status === 'done' || status === 'ok' || status === 'deviation';
  return (
    <button type="button" className="kit-tile" data-s={status} onClick={onOpen}>
      <span className="kit-tile-time">{clock(due)}</span>
      <span className="kit-tile-title">{title}</span>
      {place && <span className="kit-tile-place">{place}</span>}
      <span className="kit-tile-foot">
        <StatusPill status={status} />
        {settled ? result && <span className="kit-tile-result">{result}</span> : <DueBadge due={due} now={now} />}
        {onOpen && <ChevronRight size={22} aria-hidden className="kit-tile-go" />}
      </span>
    </button>
  );
}
