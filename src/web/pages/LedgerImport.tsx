import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, CircleAlert, Download, Lock, Pencil, Plus } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { euro } from '../../shared/fees.ts';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { LedgerLayout } from './Ledger.tsx';
import { readText } from './settings/ImportSettings.tsx';

interface ChartPreview {
  rows: { line: number; number: string; name: string; action: 'create' | 'update' | 'skip' | 'conflict' | 'error'; changes: { field: string; before: string; after: string }[]; messages: string[] }[];
  counts: Record<'create' | 'update' | 'skip' | 'conflict' | 'error', number>;
  ignored: string[];
  planHash: string;
}
interface DatevPreview {
  header: { from: string | null; to: string | null; consultant: string; client: string };
  rows: { line: number; action: 'create' | 'skip' | 'error'; date: string; text: string; amountCents: number; debit: string; credit: string; messages: string[] }[];
  counts: Record<'create' | 'skip' | 'error', number>;
  amountCents: number;
  newAccount: string | null;
  alreadyImportedAt: string | null;
  bankOverlap: number;
  planHash: string;
}
interface Run { id: string; fileName: string | null; counts: Record<string, number>; createdAt: string; rolledBackAt: string | null; entryCount: number; closed: boolean }
type Picked = { name: string; content: string };

const message = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');

/** A file input that reads the file as text (UTF-8, else Windows-1252) and forgets the dry run on change. */
function FilePick({ id, label, accept, onPick }: { id: string; label: string; accept: string; onPick: (f: Picked | undefined) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="file" accept={accept} className="input" onChange={async (e) => { const f = e.target.files?.[0]; onPick(f ? { name: f.name, content: await readText(f) } : undefined); }} />
    </div>
  );
}

export function LedgerImport({ me }: { me: Me }) {
  useTitle('Buchhaltung · Import');
  const canWrite = me.permissions.ledger === 'write';
  return (
    <LedgerLayout me={me}>
      <p className="muted" style={{ marginBottom: 'var(--s-5)', maxWidth: '72ch' }}>
        Für den Wechsel nach OpenVerein: erst den Kontenplan, dann den Saldenvortrag und die Buchungen des laufenden Jahres aus DATEV. Jeder Import läuft zuerst als Probelauf; gebucht wird nur, was Du dann bestätigst.
      </p>
      <ChartImport canWrite={canWrite} />
      <DatevImport canWrite={canWrite} />
    </LedgerLayout>
  );
}

function ChartImport({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<Picked>();
  // A new input after each import, so the same file can be picked again.
  const [pick, setPick] = useState(0);
  const [preview, setPreview] = useState<ChartPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  async function run(dry: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      if (dry) setPreview(await api<ChartPreview>('/ledger/accounts/import/preview', { method: 'POST', body: { fileName: file!.name, content: file!.content } }));
      else {
        const r = await api<ChartPreview>('/ledger/accounts/import', { method: 'POST', body: { fileName: file!.name, content: file!.content, planHash: preview!.planHash } });
        setDone(`Kontenplan übernommen: ${r.counts.create} neu, ${r.counts.update} geändert.`);
        setPreview(undefined);
        setFile(undefined);
        setPick((n) => n + 1);
        await qc.invalidateQueries({ queryKey: ['ledger-accounts'] });
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const changed = preview?.rows.filter((r) => r.action !== 'skip') ?? [];
  const writes = preview ? preview.counts.create + preview.counts.update : 0;
  return (
    <section aria-labelledby="chart">
      <h2 id="chart" style={{ marginBottom: 'var(--s-2)' }}>Kontenplan</h2>
      <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '72ch' }}>
        CSV mit den Spalten Konto, Bezeichnung, Art, Sphäre, DATEV-Konto, aktiv und ausgeblendet; DATEV-Kontenbeschriftungen gehen auch. Der Import legt Konten an und ändert Bezeichnung, Sphäre und DATEV-Nummer. Er löscht nie ein Konto und ändert keine Kontoart.
      </p>
      <div className="actions-row" style={{ marginTop: 0, marginBottom: 'var(--s-4)' }}>
        <a className="btn" href="/api/v1/ledger/accounts.csv"><Download size={16} aria-hidden /> Kontenplan als CSV</a>
      </div>
      {done && <div className="alert alert-ok" role="status">{done}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {canWrite && (
        <div className="inline-form ledger-import-form">
          <FilePick key={pick} id="chart-file" label="Kontenplan-Datei (CSV)" accept=".csv,text/csv" onPick={(f) => { setFile(f); setPreview(undefined); setDone(undefined); }} />
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary" disabled={!file || busy} aria-busy={busy} onClick={() => void run(true)}>{preview ? 'Probelauf wiederholen' : 'Probelauf'}</button>
          </div>
        </div>
      )}
      {preview && (
        <div className="ledger-import-result">
          <dl className="figures">
            <div><dt>neu</dt><dd>{preview.counts.create}</dd></div>
            <div><dt>geändert</dt><dd>{preview.counts.update}</dd></div>
            <div><dt>unverändert</dt><dd>{preview.counts.skip}</dd></div>
            <div><dt>Konflikte</dt><dd>{preview.counts.conflict}</dd></div>
            <div><dt>mit Fehlern</dt><dd>{preview.counts.error}</dd></div>
          </dl>
          {preview.ignored.length > 0 && <p className="muted">Nicht übernommen, weil OpenVerein dafür kein Feld hat: {preview.ignored.join(', ')}.</p>}
          {changed.length > 0 && (
            <>
              <h3>Das ändert sich</h3>
              <ul className="effects" aria-label="Konten im Probelauf">
                {changed.map((r) => (
                  <li key={r.line}>
                    <span className="fixed">{r.action === 'create' ? <Plus size={16} aria-hidden /> : r.action === 'update' ? <Pencil size={16} aria-hidden /> : <CircleAlert size={16} aria-hidden />}</span>
                    <span className="obj">
                      {r.number || `Zeile ${r.line}`} {r.name}{' '}
                      <span className="status" data-s={r.action === 'create' || r.action === 'update' ? 'active' : 'rejected'}>{{ create: 'neu', update: 'geändert', conflict: 'Konflikt', error: 'Fehler', skip: '' }[r.action]}</span>
                    </span>
                    {r.changes.map((c) => <span key={c.field} className="delta">{c.field}: <del>{c.before}</del> → <ins>{c.after}</ins></span>)}
                    {r.messages.length > 0 && <span className="need">Zeile {r.line}: {r.messages.join(' ')}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="actions-row">
            <button className="btn btn-primary" disabled={busy || writes === 0} aria-busy={busy} onClick={() => void run(false)}>{writes === 0 ? 'Nichts zu übernehmen' : `${writes} Konten übernehmen`}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function DatevImport({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const runs = useQuery({ queryKey: ['ledger-imports'], queryFn: () => api<Run[]>('/ledger/imports') });
  const [file, setFile] = useState<Picked>();
  // A new input after each import, so the same file can be picked again.
  const [pick, setPick] = useState(0);
  const [preview, setPreview] = useState<DatevPreview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [confirm, setConfirm] = useState<string | null>(null);
  const refresh = () => Promise.all(['ledger-imports', 'journal', 'ledger-accounts'].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  async function run(dry: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      if (dry) setPreview(await api<DatevPreview>('/ledger/imports/datev/preview', { method: 'POST', body: { fileName: file!.name, content: file!.content } }));
      else {
        const r = await api<Run>('/ledger/imports/datev', { method: 'POST', body: { fileName: file!.name, content: file!.content, planHash: preview!.planHash } });
        setDone(`${r.entryCount} Buchungen importiert. Du findest sie im Journal mit der Herkunft „Import“.`);
        setPreview(undefined);
        setFile(undefined);
        setPick((n) => n + 1);
        await refresh();
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  async function rollback(id: string) {
    setError(undefined);
    setDone(undefined);
    try {
      const r = await api<Run>(`/ledger/imports/${id}/rollback`, { method: 'POST' });
      setDone(`Import zurückgenommen: ${r.entryCount} Buchungen sind storniert.`);
      await refresh();
    } catch (err) {
      setError(message(err));
    }
  }

  const problems = preview?.rows.filter((r) => r.action !== 'create' || r.messages.length > 0) ?? [];
  const bookings = preview?.rows.filter((r) => r.action === 'create') ?? [];
  return (
    <section className="section" aria-labelledby="datev-import">
      <h2 id="datev-import" style={{ marginBottom: 'var(--s-2)' }}>DATEV-Buchungsstapel</h2>
      <p className="muted" style={{ marginBottom: 'var(--s-4)', maxWidth: '72ch' }}>
        Buchungsstapel im Format EXTF (aus DATEV, von Deiner Steuerberatung oder aus dem alten Programm). Der Saldenvortrag auf 9000 landet auf dem Konto „Saldenvorträge“ und zählt nicht zur EÜR. Konten werden über ihre DATEV-Nummer gefunden; trag sie vorher im Kontenplan ein. Zahlungen von Debitoren landen auf der offenen Rechnung über genau diesen Betrag, sonst auf Geldtransit. Importiere nur Zeiträume, die Du nicht auch als Kontoauszug in OpenVerein einliest.
      </p>
      {done && <div className="alert alert-ok" role="status">{done}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {canWrite && (
        <div className="inline-form ledger-import-form">
          <FilePick key={pick} id="datev-file" label="Buchungsstapel (EXTF_….csv)" accept=".csv,text/csv" onPick={(f) => { setFile(f); setPreview(undefined); setDone(undefined); }} />
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button className="btn btn-primary" disabled={!file || busy} aria-busy={busy} onClick={() => void run(true)}>{preview ? 'Probelauf wiederholen' : 'Probelauf'}</button>
          </div>
        </div>
      )}
      {preview && (
        <div className="ledger-import-result">
          <p>
            Stapel {preview.header.from ? formatDate(preview.header.from) : '?'} bis {preview.header.to ? formatDate(preview.header.to) : '?'}
            <span className="meta"> · Berater {preview.header.consultant || '—'} · Mandant {preview.header.client || '—'}</span>
          </p>
          {preview.alreadyImportedAt && <div className="alert alert-warn" role="status">Diese Datei wurde am {new Date(preview.alreadyImportedAt).toLocaleString('de-DE')} schon importiert. Schon gebuchte Zeilen werden übersprungen.</div>}
          {preview.bankOverlap > 0 && <div className="alert alert-warn" role="status">{preview.bankOverlap === 1 ? '1 Buchung fällt' : `${preview.bankOverlap} Buchungen fallen`} in einen Zeitraum, für den schon ein Kontoauszug eingelesen ist. Sie stünden dann doppelt im Journal. Prüf die markierten Zeilen, bevor Du importierst.</div>}
          <dl className="figures">
            <div><dt>zu buchen</dt><dd>{preview.counts.create}</dd></div>
            <div><dt>Summe</dt><dd>{euro(preview.amountCents)}</dd></div>
            <div><dt>schon importiert</dt><dd>{preview.counts.skip}</dd></div>
            <div><dt>mit Fehlern</dt><dd>{preview.counts.error}</dd></div>
          </dl>
          {preview.newAccount && <p>Neues Konto: <strong>{preview.newAccount}</strong> (außerhalb der EÜR, Gegenkonto des Saldenvortrags).</p>}
          {problems.length > 0 && (
            <ul className="timeline" aria-label="Hinweise je Zeile">
              {problems.map((r) => (
                <li key={r.line} style={{ gridTemplateColumns: 'auto 1fr' }}>
                  <span className="meta num">Zeile {r.line}</span>
                  <span>
                    <span className="name">{r.text}</span> <span className="status" data-s={r.action === 'error' ? 'rejected' : r.action === 'skip' ? 'former' : 'active'}>{{ error: 'Fehler', skip: 'übersprungen', create: 'wird gebucht' }[r.action]}</span>
                    <div className="meta">{r.messages.join(' ')}</div>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {bookings.length > 0 && (
            <details className="ledger-import-rows">
              <summary><ChevronRight size={16} aria-hidden /> {bookings.length} Buchungen ansehen</summary>
              <div className="table-wrap">
                <table className="table" aria-label="Buchungen im Probelauf">
                  <thead><tr><th scope="col" className="num">Datum</th><th scope="col">Text</th><th scope="col" className="num">Soll</th><th scope="col" className="num">Haben</th><th scope="col" className="num">Betrag</th></tr></thead>
                  <tbody>
                    {bookings.map((r) => <tr key={r.line}><td className="num">{formatDate(r.date)}</td><td>{r.text}</td><td className="num">{r.debit}</td><td className="num">{r.credit}</td><td className="num">{euro(r.amountCents)}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <div className="actions-row">
            <button className="btn btn-primary" disabled={busy || preview.counts.create === 0} aria-busy={busy} onClick={() => void run(false)}>{preview.counts.create === 0 ? 'Nichts Neues zu buchen' : `${preview.counts.create} Buchungen über ${euro(preview.amountCents)} importieren`}</button>
          </div>
          {preview.counts.create > 0 && <p className="meta">Zurücknehmen geht, solange keine dieser Buchungen im abgeschlossenen Zeitraum liegt.</p>}
        </div>
      )}

      <h3 style={{ marginTop: 'var(--s-6)' }}>Bisherige Importe</h3>
      {runs.data?.length === 0 && <p className="muted">Noch keine.</p>}
      <ul className="timeline ledger-import-runs">
        {runs.data?.map((r) => (
          <li key={r.id}>
            <span>
              {r.fileName ?? 'DATEV-Import'}
              <span className="meta"> · {new Date(r.createdAt).toLocaleString('de-DE')} · {r.entryCount} Buchungen{r.counts.error ? `, ${r.counts.error} Zeilen mit Fehlern` : ''}</span>
              {r.rolledBackAt && <span className="pill" style={{ marginLeft: 8 }}>zurückgenommen</span>}
            </span>
            {canWrite && !r.rolledBackAt && (r.closed
              ? <span className="meta"><Lock size={14} aria-hidden /> Zeitraum abgeschlossen</span>
              : confirm === r.id
                ? <span className="actions-inline"><span className="meta">{r.entryCount} Buchungen auf ihr Datum stornieren?</span><button className="btn btn-danger" onClick={() => { setConfirm(null); void rollback(r.id); }}>Stornieren</button><button className="btn btn-ghost" onClick={() => setConfirm(null)}>Abbrechen</button></span>
                : <button className="btn btn-ghost" onClick={() => setConfirm(r.id)}>Zurücknehmen</button>)}
          </li>
        ))}
      </ul>
    </section>
  );
}
