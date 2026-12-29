import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, FileText, Printer } from 'lucide-react';
import type { FoodLabelDetail, LabelPrint, PrintInfo, ReleaseDetail } from '../../../../shared/labels/label.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Control, ErrorNote } from './common.tsx';

const useRelease = (id: string, enabled = true) => useQuery({ queryKey: ['lab', 'release', id], queryFn: () => api<ReleaseDetail>(`/labels/releases/${id}`), enabled });
const printPdf = (id: string) => `/api/v1/labels/prints/${id}.pdf`;

/** The daily job: date, lot, number, print. Only the current release can be printed. */
export function PrintPanel({ releaseId, canWrite, onChanged }: { releaseId: string; canWrite: boolean; onChanged: () => Promise<unknown> }) {
  const tx = useText();
  const fmt = useFormat();
  const q = useRelease(releaseId);
  const [date, setDate] = useState('');
  const [stamped, setStamped] = useState(false);
  const [place, setPlace] = useState('');
  const [lot, setLot] = useState('');
  const [copies, setCopies] = useState('1');
  const [layout, setLayout] = useState<LabelPrint['layout']>('single');
  const [own, setOwn] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [printed, setPrinted] = useState<PrintInfo>();
  if (!q.data) return <ErrorNote error={q.error} />;
  if (!q.data.printable || !canWrite) return null;
  const kind = q.data.snapshot.content.dateKind;
  const n = /^\d{1,4}$/.test(copies.trim()) ? Number(copies) : 0;
  const err = (k: string) => own[k] ?? (error instanceof ApiError ? error.fieldError(k) : undefined);
  async function print(e: FormEvent) {
    e.preventDefault();
    const bad: Record<string, string> = {};
    if (!stamped && !date) bad.date = tx('haccp.lab.prt.dateMissing');
    if (stamped && !place.trim()) bad.datePlace = tx('haccp.lab.required');
    if (stamped && !lot.trim()) bad.lot = tx('haccp.lab.prt.lotNeeded');
    if (n < 1 || n > 1000) bad.copies = tx('haccp.lab.prt.copiesBad');
    setOwn(bad);
    setError(undefined);
    setPrinted(undefined);
    if (Object.keys(bad).length) return;
    setBusy(true);
    try {
      const body: LabelPrint = { date: stamped ? null : date, ...(stamped ? { datePlace: place.trim() } : {}), ...(lot.trim() ? { lot: lot.trim() } : {}), copies: n, layout };
      setPrinted(await api<PrintInfo>(`/labels/releases/${releaseId}/print`, { method: 'POST', body }));
      await q.refetch();
    } catch (x) {
      setError(x);
      if (x instanceof ApiError && x.problem.status === 409) await onChanged();
    } finally { setBusy(false); }
  }
  return (
    <section className="lab-printing" aria-labelledby="print-title">
      <h3 id="print-title">{tx('haccp.lab.prt.title')}</h3>
      <p className="meta">{tx('haccp.lab.prt.release', { number: q.data.release.number, name: q.data.release.releasedName, date: fmt.date(q.data.release.releasedAt) })}</p>
      <form noValidate onSubmit={(e) => void print(e)}>
        <div className="lab-print-fields">
          {stamped
            ? <Field label={tx('haccp.lab.prt.place')} hint={tx('haccp.lab.prt.placeHint')} lang="de" maxLength={80} value={place} error={err('datePlace')} onChange={(e) => setPlace(e.target.value)} />
            : <Field label={tx(`haccp.lab.date.${kind}`)} type="date" value={date} error={err('date')} onChange={(e) => setDate(e.target.value)} />}
          <Field label={stamped ? tx('haccp.lab.prt.lot') : tx('haccp.team.optional', { label: tx('haccp.lab.prt.lot') })} maxLength={60} value={lot} error={err('lot')} onChange={(e) => setLot(e.target.value)} />
          <Field label={tx('haccp.lab.prt.copies')} inputMode="numeric" value={copies} error={err('copies')} onChange={(e) => setCopies(e.target.value)} />
          <Control id="print-layout" label={tx('haccp.lab.prt.layout')}>
            {(p) => <select className="select" {...p} value={layout} onChange={(e) => setLayout(e.target.value as LabelPrint['layout'])}><option value="single">{tx('haccp.lab.prt.single')}</option><option value="a4">{tx('haccp.lab.prt.a4')}</option></select>}
          </Control>
        </div>
        <label className="check"><input type="checkbox" checked={stamped} onChange={(e) => setStamped(e.target.checked)} /> {tx('haccp.lab.prt.stamped')}</label>
        <p>{q.data.notice}</p>
        <ErrorNote error={error} />
        <button className="btn btn-primary" disabled={busy}><Printer size={20} aria-hidden /> {tx('haccp.lab.prt.make')}</button>
      </form>
      {printed && <div className="alert alert-ok lab-next" role="status"><span>{tx('haccp.lab.prt.ready', { n: printed.copies })}</span><a className="btn btn-primary" href={printPdf(printed.id)} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden /> {tx('haccp.lab.prt.open')}</a></div>}
    </section>
  );
}

export function Releases({ releases, current, canWrite, onChanged }: { releases: FoodLabelDetail['releases']; current?: string; canWrite: boolean; onChanged: () => Promise<unknown> }) {
  const tx = useText();
  if (!releases.length) return null;
  return (
    <section className="lab-releases">
      <h3>{tx('haccp.lab.rel.title')}</h3>
      {releases.map((r) => <ReleaseRow key={r.id} r={r} current={r.id === current} canWrite={canWrite} onChanged={onChanged} />)}
    </section>
  );
}

function ReleaseRow({ r, current, canWrite, onChanged }: { r: FoodLabelDetail['releases'][number]; current: boolean; canWrite: boolean; onChanged: () => Promise<unknown> }) {
  const tx = useText();
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const q = useRelease(r.id, open);
  const shop = useQuery({ queryKey: ['lab', 'shop', r.id], queryFn: () => api<{ text: string; html: string }>(`/labels/releases/${r.id}/shop-text`), enabled: !!q.data?.printable });
  async function withdraw(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try { await api(`/labels/releases/${r.id}/withdraw`, { method: 'POST', body: { reason: reason.trim() } }); await onChanged(); } catch (x) { setError(x); }
    setBusy(false);
  }
  return (
    <details className="lab-more" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{tx('haccp.lab.rel.row', { number: r.number, name: r.releasedName, date: fmt.date(r.releasedAt) })}{r.withdrawal ? ` · ${tx('haccp.lab.status.withdrawn')}` : !current ? ` · ${tx('haccp.lab.rel.replaced')}` : ''}</summary>
      {r.withdrawal && <p>{tx('haccp.lab.rel.withdrawn', { name: r.withdrawal.name, date: fmt.date(r.withdrawal.at), reason: r.withdrawal.reason })}</p>}
      <ErrorNote error={q.error ?? shop.error ?? error} />
      <p><a href={`/api/v1/labels/releases/${r.id}/calculation.pdf`} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden /> {tx('haccp.lab.rel.sheet')}</a></p>
      {q.data && (
        <>
          <h4>{tx('haccp.lab.rel.prints')}</h4>
          {q.data.prints.length > 0 && <p className="meta">{q.data.printable ? tx('haccp.lab.rel.viewHint') : tx('haccp.lab.rel.viewMarked')}</p>}
          {q.data.prints.length === 0 ? <p className="muted">{tx('haccp.lab.rel.noPrints')}</p> : (
            <ul className="lab-links">{q.data.prints.map((p) => <li key={p.id}><a href={printPdf(p.id)} target="_blank" rel="noreferrer">{tx('haccp.lab.rel.view', { date: fmt.date(p.createdAt), n: p.copies })}</a><br /><span className="muted"><span lang="de">{[p.dateText, p.lot].filter(Boolean).join(', ')}</span> · {p.printedName}</span></li>)}</ul>
          )}
        </>
      )}
      {q.data?.printable && shop.data && (
        <>
          <h4>{tx('haccp.lab.rel.shop')}</h4>
          <p className="meta">{tx('haccp.lab.rel.shopHint')}</p>
          <pre className="lab-shop" lang="de" tabIndex={0}>{shop.data.text}</pre>
          <div className="actions-row"><CopyButton text={shop.data.text} label={tx('haccp.lab.rel.copyText')} /><CopyButton text={shop.data.html} label={tx('haccp.lab.rel.copyHtml')} /></div>
        </>
      )}
      {current && canWrite && !r.withdrawal && (
        <form className="lab-withdraw" onSubmit={(e) => void withdraw(e)}>
          <h4>{tx('haccp.lab.rel.withdraw')}</h4>
          <Field label={tx('haccp.lab.rel.reason')} hint={tx('haccp.lab.rel.withdrawHint')} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn btn-danger" disabled={busy || !reason.trim()}>{tx('haccp.lab.rel.withdraw')}</button>
        </form>
      )}
    </details>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const tx = useText();
  const [state, setState] = useState<'done' | 'failed'>();
  return <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => setState('done'), () => setState('failed'))}><Copy size={18} aria-hidden /> <span aria-live="polite">{state === 'done' ? tx('haccp.lab.rel.copied') : state === 'failed' ? tx('haccp.lab.rel.copyFailed') : label}</span></button>;
}
