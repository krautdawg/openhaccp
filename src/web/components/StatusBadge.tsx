import { useText, type TextKey } from '../lang/index.ts';

/** Status of a record as a coloured word. A product adds its own states here and in app.css (`.status[data-s]`). */
export const STATUS_LABEL: Record<string, TextKey> = { active: 'shell.status.active', archived: 'shell.status.archived', anonymised: 'shell.status.anonymised' };

export function StatusBadge({ status }: { status: string }) {
  const tx = useText();
  return <span className="status" data-s={status}>{STATUS_LABEL[status] ? tx(STATUS_LABEL[status]) : status}</span>;
}
