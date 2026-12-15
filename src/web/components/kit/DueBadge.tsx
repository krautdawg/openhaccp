import { clock } from './status.ts';

/**
 * When a check is due, in words and with a tabular time: "fällig 14:00", "in 25 Min.", "überfällig seit 14:00".
 * `now` comes in as a prop so the parent decides how often it ticks (and tests stay deterministic).
 */
export function DueBadge({ due, now }: { due: Date; now: Date }) {
  const min = Math.round((due.getTime() - now.getTime()) / 60_000);
  const late = min < 0;
  const text = late ? `überfällig seit ${clock(due)}` : min <= 60 ? `fällig in ${min} Min.` : `fällig ${clock(due)}`;
  return (
    <span className="kit-due" data-late={late || undefined}>
      <time dateTime={due.toISOString()}>{text}</time>
    </span>
  );
}
