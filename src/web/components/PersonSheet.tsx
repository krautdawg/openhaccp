import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Mail, Phone } from 'lucide-react';
import { ACTION_LABEL } from '../../shared/access.ts';
import { formatDate } from '../../shared/dates.ts';
import { displayName, type Person } from '../../shared/persons.ts';
import { api, ApiError } from '../lib/api.ts';
import { PersonCustom } from './CustomFields.tsx';
import { Field } from './Field.tsx';
import { InlineEdit } from './InlineEdit.tsx';
import { LetterForm } from './LetterForm.tsx';
import { PersonFiles } from './PersonFiles.tsx';
import { PersonPrivacy } from './PersonPrivacy.tsx';
import { Sheet } from './Sheet.tsx';
import { StatusBadge } from './StatusBadge.tsx';

type Tab = 'overview' | 'files' | 'privacy' | 'history' | 'letter';
const TABS: [Tab, string][] = [['overview', 'Überblick'], ['files', 'Dateien'], ['privacy', 'Datenschutz'], ['history', 'Verlauf']];
const errorText = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');

/** One person: contact details edited in place, custom fields, files, privacy and the change history. */
export function PersonSheet({ id, onClose, permissions }: { id: string | null; onClose: () => void; permissions: Record<string, string> }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: m, error } = useQuery({ queryKey: ['person', id], queryFn: () => api<Person>(`/persons/${id}`), enabled: !!id });
  const [tab, setTab] = useState<Tab>('overview');
  const [sheetError, setSheetError] = useState<string>();
  useEffect(() => { setTab('overview'); setSheetError(undefined); }, [id]);
  const canWrite = permissions.persons === 'write' && !!m && m.status === 'active' && !m.anonymised;

  // The latest version known to this sheet: edits in quick succession each send the newest one.
  const version = useRef<string | undefined>(undefined);
  useEffect(() => { if (m) version.current = m.version; }, [m]);
  const refresh = (next: Person) => {
    version.current = next.version;
    qc.setQueryData(['person', id], next);
    void qc.invalidateQueries({ queryKey: ['persons'] });
  };
  const reload = async () => refresh(await api<Person>(`/persons/${id}`));
  // A change made by someone else in the meantime is not overwritten: the sheet reloads and the user tries again.
  const patch = async (body: Record<string, unknown>) => {
    try {
      refresh(await api<Person>(`/persons/${id}`, { method: 'PATCH', body, ifMatch: version.current }));
    } catch (err) {
      if (err instanceof ApiError && err.problem.status === 412) void reload();
      throw err;
    }
  };
  const archive = async (path: 'archive' | 'unarchive') => {
    setSheetError(undefined);
    try {
      refresh(await api<Person>(`/persons/${id}/${path}`, { method: 'POST' }));
    } catch (err) {
      setSheetError(errorText(err));
    }
  };

  const footer = m && permissions.persons === 'write' && !m.anonymised ? (
    <>
      {m.status === 'active'
        ? <button type="button" className="btn btn-ghost" onClick={() => void archive('archive')}>Archivieren</button>
        : <button type="button" className="btn" onClick={() => void archive('unarchive')}>Aus dem Archiv holen</button>}
      <span style={{ flex: 1 }} />
      {permissions.communication === 'write' && <button type="button" className="btn" onClick={() => setTab('letter')}>Brief schreiben</button>}
    </>
  ) : undefined;

  return (
    <Sheet title={m ? displayName(m) || 'Person' : 'Person'} open={!!id} onClose={onClose} footer={footer}>
      {error && <div className="alert alert-error" role="alert">{(error as Error).message}</div>}
      {sheetError && <div className="alert alert-error" role="alert">{sheetError}</div>}
      {!m && !error && <div className="skeleton" style={{ width: '60%' }} />}
      {m && (
        <>
          <div className="person-head">
            <div className="sheet-sub">
              <StatusBadge status={m.anonymised ? 'anonymised' : m.status} />
            </div>
            <div className="person-actions">
              {m.email && (permissions.communication === 'write'
                ? <button type="button" className="btn" onClick={() => navigate('/kommunikation', { state: { personIds: [m.id] } })}><Mail size={16} aria-hidden /> E-Mail</button>
                : <a className="btn" href={`mailto:${m.email}`}><Mail size={16} aria-hidden /> E-Mail</a>)}
              {m.phone && <a className="btn" href={`tel:${m.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} aria-hidden /> Anrufen</a>}
            </div>
          </div>
          <div className="sheet-tabs" role="tablist" aria-label="Bereiche">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
                onKeyDown={(e) => {
                  const i = TABS.findIndex(([x]) => x === k);
                  const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length] : undefined;
                  if (next) { e.preventDefault(); setTab(next[0]); document.getElementById(`tab-${next[0]}`)?.focus(); }
                }}>{label}</button>
            ))}
          </div>

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="sheet-panel">
            {tab === 'overview' && (
              <>
                <section className="sheet-section" aria-labelledby="s-contact">
                  <h3 id="s-contact">Kontakt</h3>
                  <dl className="facts">
                    {m.kind === 'natural' ? (
                      <>
                        <dt>Vorname</dt>
                        <dd>{canWrite ? <InlineEdit label="Vorname" value={m.firstName} onSave={(v) => patch({ firstName: v })} /> : m.firstName}</dd>
                        <dt>Nachname</dt>
                        <dd>{canWrite ? <InlineEdit label="Nachname" field="lastName" value={m.lastName} onSave={(v) => patch({ lastName: v })} /> : m.lastName}</dd>
                      </>
                    ) : (
                      <>
                        <dt>Firma</dt>
                        <dd>{canWrite ? <InlineEdit label="Firma" field="companyName" value={m.companyName} onSave={(v) => patch({ companyName: v })} /> : m.companyName}</dd>
                      </>
                    )}
                    {m.email !== undefined && <><dt>E-Mail</dt><dd>{canWrite ? <InlineEdit label="E-Mail" type="email" field="email" value={m.email} onSave={(v) => patch({ email: v })} /> : m.email}</dd></>}
                    {m.phone !== undefined && <><dt>Telefon</dt><dd>{canWrite ? <InlineEdit label="Telefon" type="tel" value={m.phone} onSave={(v) => patch({ phone: v })} /> : m.phone}</dd></>}
                    <dt>Anschrift</dt>
                    <dd>{canWrite ? <AddressEdit m={m} onSave={patch} /> : addressText(m)}</dd>
                    {m.birthDate !== undefined && <><dt>Geburtsdatum</dt><dd>{canWrite ? <InlineEdit label="Geburtsdatum" type="date" field="birthDate" value={m.birthDate} display={formatDate} onSave={(v) => patch({ birthDate: v || null })} /> : formatDate(m.birthDate)}</dd></>}
                    {m.note !== undefined && <><dt>Notiz</dt><dd>{canWrite ? <InlineEdit label="Notiz" type="textarea" value={m.note} onSave={(v) => patch({ note: v })} /> : m.note}</dd></>}
                  </dl>
                </section>
                <PersonCustom m={m} canWrite={canWrite} onChanged={refresh} ifMatch={() => version.current} />
              </>
            )}
            {tab === 'files' && <PersonFiles personId={m.id} canWrite={canWrite} />}
            {tab === 'privacy' && <PersonPrivacy personId={m.id} canWrite={permissions.persons === 'write'} onAnonymised={() => void reload()} />}
            {tab === 'letter' && <LetterForm personIds={[m.id]} onDone={() => setTab('overview')} />}
            {tab === 'history' && <History personId={m.id} canRead={!!permissions.audit && permissions.audit !== 'none'} />}
          </div>
        </>
      )}
    </Sheet>
  );
}

function History({ personId, canRead }: { personId: string; canRead: boolean }) {
  const { data } = useQuery({ queryKey: ['audit', personId], queryFn: () => api<{ items: { id: number; at: string; actor: string; action: string }[] }>(`/audit-events?entityId=${personId}&limit=50`), enabled: canRead });
  if (!canRead) return <p className="muted">Den Verlauf siehst Du mit Leserecht auf das Protokoll.</p>;
  return (
    <section className="sheet-section" aria-labelledby="s-history">
      <h3 id="s-history">Verlauf</h3>
      <ol className="timeline">
        {data?.items.map((t) => (
          <li key={t.id}>
            <time dateTime={t.at}>{new Date(t.at).toLocaleDateString('de-DE')}</time>
            <span>{ACTION_LABEL[t.action] ?? t.action} <span className="muted">· {t.actor}</span></span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const addressText = (m: Person) => [m.street, [m.postalCode, m.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Street, postal code and city belong together and are edited together. */
function AddressEdit({ m, onSave }: { m: Person; onSave: (body: Record<string, unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  if (!editing) {
    return (
      <div className="inline-edit">
        <button type="button" className="value" onClick={() => { setError(undefined); setEditing(true); }}>
          {addressText(m) || <span className="placeholder">hinzufügen</span>}<span className="sr-only">, Anschrift bearbeiten</span>
        </button>
      </div>
    );
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await onSave({ street: f.get('street'), postalCode: f.get('postalCode'), city: f.get('city'), country: m.country });
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="address-edit" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), e.preventDefault(), setEditing(false))}>
      <Field label="Straße und Hausnummer" name="street" defaultValue={m.street ?? ''} autoFocus />
      <div className="form-row">
        <Field label="PLZ" name="postalCode" inputMode="numeric" defaultValue={m.postalCode ?? ''} error={error?.fieldError('postalCode')} />
        <Field label="Ort" name="city" defaultValue={m.city ?? ''} />
      </div>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" aria-busy={busy} disabled={busy}>Speichern</button>
        <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>Abbrechen</button>
      </div>
    </form>
  );
}
