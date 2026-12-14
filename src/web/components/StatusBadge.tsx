/** Status of a record as a coloured word. A product adds its own states here and in app.css (`.status[data-s]`). */
export const STATUS_LABEL: Record<string, string> = { active: 'Aktiv', archived: 'Archiviert', anonymised: 'Anonymisiert' };

export const StatusBadge = ({ status }: { status: string }) => <span className="status" data-s={status}>{STATUS_LABEL[status] ?? status}</span>;
