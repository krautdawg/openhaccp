import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { euro, PAYMENT_METHOD_LABEL, type FeeRun, type WarningCode } from '../../shared/fees.ts';
import { Field } from '../components/Field.tsx';
import { MandateLetters } from '../components/MandateLetters.tsx';
import { SendInvoiceMail } from '../components/SendInvoiceMail.tsx';
import { api, ApiError } from '../lib/api.ts';
import { todayLocal, useGroups } from '../lib/hooks.ts';
import { useTitle } from '../lib/useTitle.ts';
import { FeesLayout } from './Fees.tsx';

type Summary = Omit<FeeRun, 'members'>;
const STATUS = { preview: 'Vorschau', posted: 'Ausgestellt', cancelled: 'Aufgehoben' } as const;

export function FeeRuns({ me }: { me: Me }) {
  useTitle('Beitragsläufe');
  const canWrite = me.permissions.fees === 'write' && me.permissions.invoices === 'write';
  const runs = useQuery({ queryKey: ['fee-runs'], queryFn: () => api<Summary[]>('/fee-runs') });
  const { data: groups } = useGroups();
  const navigate = useNavigate();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const year = todayLocal().slice(0, 4);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    setBusy(true);
    try {
      const r = await api<FeeRun>('/fee-runs', { method: 'POST', body: { until: f.get('until'), issueDate: f.get('issueDate') || undefined, dueDate: f.get('dueDate') || undefined, groupId: f.get('groupId') || null } });
      navigate(`/beitraege/laeufe/${r.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <FeesLayout>
      {canWrite && (
        <form className="inline-form" style={{ marginTop: 0, marginBottom: 'var(--s-6)' }} onSubmit={create} noValidate aria-label="Neuer Beitragslauf">
          <h3>Neuer Beitragslauf</h3>
          <p className="meta" style={{ marginTop: 'calc(-1 * var(--s-2))' }}>Rechnet alle Zeiträume ab, die bis zum Stichtag beginnen. Du siehst erst eine Vorschau; ausgestellt wird nichts, bevor Du bestätigst.</p>
          {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
          <div className="form-row">
            <Field label="Abrechnen bis (Stichtag)" name="until" type="date" defaultValue={`${year}-12-31`} required error={error?.fieldError('until')} />
            <div className="field">
              <label htmlFor="run-group">Mitglieder</label>
              <select id="run-group" name="groupId" className="select" style={{ width: '100%' }}>
                <option value="">Alle</option>
                {groups?.map((g) => <option key={g.id} value={g.id}>nur {g.name}</option>)}
              </select>
            </div>
          </div>
          <div className="form-row">
            <Field label="Rechnungsdatum" name="issueDate" type="date" defaultValue={todayLocal()} />
            <Field label="Fällig am" name="dueDate" type="date" hint="Leer lassen: Zahlungsziel aus den Einstellungen." error={error?.fieldError('dueDate')} />
          </div>
          <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" aria-busy={busy} disabled={busy}>Vorschau erstellen</button></div>
        </form>
      )}
      <Schedule canWrite={canWrite} />
      <div className="table-wrap">
        {runs.data?.length === 0 ? (
          <div className="empty-state"><h3>Noch kein Beitragslauf.</h3><p>Ordne Mitgliedern Beitragsarten zu, dann erstellst Du hier die erste Vorschau.</p></div>
        ) : (
          <table className="table" aria-label="Beitragsläufe">
            <thead><tr><th scope="col">Erstellt</th><th scope="col">Bis</th><th scope="col">Status</th><th scope="col" className="num">Mitglieder</th><th scope="col" className="num">Summe</th><th scope="col" className="num hide-sm">Rechnungen</th></tr></thead>
            <tbody>
              {runs.data?.map((r) => (
                <tr key={r.id} data-href tabIndex={0} onClick={() => navigate(`/beitraege/laeufe/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/beitraege/laeufe/${r.id}`)}>
                  <td className="num">{new Date(r.createdAt).toLocaleDateString('de-DE')}</td>
                  <td className="num">{formatDate(r.until)}</td>
                  <td>{STATUS[r.status]}</td>
                  <td className="num">{r.totals.members}</td>
                  <td className="num">{euro(r.totals.totalCents)}</td>
                  <td className="num hide-sm">{r.invoiceCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </FeesLayout>
  );
}

type Member = FeeRun['members'][number];
type Code = WarningCode;
type Filter = 'all' | 'warn' | 'off' | Code;

/** P5: one row per cause with what it means for the money; "other" is a warning stored before causes had codes. */
const CAUSE: Record<Code, { what: string; why: string }> = {
  no_mandate: { what: 'Lastschrift gewählt, aber kein gültiges Mandat', why: 'Die Rechnung entsteht, eingezogen wird nichts, bis ein Mandat vorliegt.' },
  no_payment_method: { what: 'Keine Zahlungsart festgelegt', why: 'Die Rechnung entsteht ohne Zahlungsweg; mit „Überweisung“ steht die Bankverbindung des Vereins darauf.' },
  zero_amount: { what: 'Betrag 0 €', why: 'Für diese Mitglieder entsteht keine Rechnung.' },
  resigned: { what: 'Gekündigt', why: 'Berechnet wird nur bis zum Austrittsdatum.' },
  other: { what: 'Sonstige Hinweise', why: '' },
};
const STEPS = ['Vorschau prüfen', 'Rechnungen ausstellen', 'Rechnungen verschicken', 'Lastschriften einziehen', 'Zahlungen abgleichen'];
const PAGE = 50;

const names = (ms: Member[]) => `${ms.slice(0, 3).map((m) => m.name).join(', ')}${ms.length > 3 ? ` und ${ms.length - 3} weitere` : ''}.`;
const range = (a: string, b: string) => `${formatDate(a).slice(0, 6)}–${formatDate(b)}`;

export function FeeRunDetail({ me }: { me: Me }) {
  const { id } = useParams();
  useTitle('Beitragslauf');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canMail = me.permissions.communication === 'write' && me.permissions.invoices !== 'none';
  const canWrite = me.permissions.fees === 'write' && me.permissions.invoices === 'write';
  const run = useQuery({ queryKey: ['fee-run', id], queryFn: () => api<FeeRun>(`/fee-runs/${id}`) });
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [confirmUndo, setConfirmUndo] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const [fixed, setFixed] = useState(false);
  const [askMandate, setAskMandate] = useState<string[]>();
  const r = run.data;

  const included = useMemo(() => {
    if (!r) return { invoices: 0, total: 0 };
    let invoices = 0;
    let total = 0;
    // Household members share one invoice; the discount shown is the preview's (it is recomputed when posting).
    const inHousehold = new Map(r.households.flatMap((h) => h.memberIds.map((id) => [id, h.householdId] as const)));
    const householdSums = new Map<string, number>();
    for (const m of r.members) {
      const sum = m.lines.filter((l) => !excluded.has(l.key)).reduce((s, l) => s + l.amountCents, 0);
      const hh = inHousehold.get(m.memberId);
      if (hh) householdSums.set(hh, (householdSums.get(hh) ?? 0) + sum);
      else if (sum > 0) invoices++;
      total += sum;
    }
    for (const h of r.households) {
      const sum = householdSums.get(h.householdId) ?? 0;
      if (sum - h.discountCents > 0) invoices++;
      total -= Math.min(h.discountCents, sum);
    }
    return { invoices, total };
  }, [r, excluded]);

  async function act(path: 'post' | 'cancel') {
    setBusy(true);
    setError(undefined);
    try {
      const next = await api<FeeRun>(`/fee-runs/${id}/${path}`, { method: 'POST', body: path === 'post' ? { excludeLineKeys: [...excluded] } : {} });
      qc.setQueryData(['fee-run', id], next);
      void qc.invalidateQueries({ queryKey: ['fee-runs'] });
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      setConfirmUndo(false);
      if (path === 'cancel' && next.status === 'cancelled' && r?.status === 'preview') navigate('/beitraege/laeufe');
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
      setConfirmUndo(false);
    } finally {
      setBusy(false);
    }
  }

  /** A changed member makes this preview stale: make a new one with the same settings and drop this one. */
  async function recreate() {
    if (!r) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await api<FeeRun>('/fee-runs', { method: 'POST', body: { until: r.until, issueDate: r.issueDate, dueDate: r.dueDate, groupId: r.groupId } });
      await api(`/fee-runs/${r.id}/cancel`, { method: 'POST', body: {} });
      void qc.invalidateQueries({ queryKey: ['fee-runs'] });
      setFixed(false);
      setExcluded(new Set());
      navigate(`/beitraege/laeufe/${next.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function setTransfer(ms: Member[]) {
    setBusy(true);
    setError(undefined);
    try {
      for (const m of ms) await api(`/members/${m.memberId}/payment-method`, { method: 'PATCH', body: { paymentMethod: 'transfer' } });
      setFixed(true);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  const toggle = (keys: string[], on: boolean) => setExcluded((s) => { const n = new Set(s); for (const k of keys) if (on) n.delete(k); else n.add(k); return n; });

  if (!r) return <FeesLayout><div className="skeleton" style={{ width: '50%' }} /></FeesLayout>;

  const billable = r.members.filter((m) => m.lines.length > 0);
  const byCause = new Map<Code, Member[]>();
  for (const m of billable) for (const c of new Set(m.warningCodes)) byCause.set(c, [...(byCause.get(c) ?? []), m]);
  const clean = billable.filter((m) => m.warnings.length === 0);
  const isOff = (m: Member) => m.lines.length > 0 && m.lines.every((l) => excluded.has(l.key));
  const offCount = billable.filter((m) => m.lines.some((l) => excluded.has(l.key))).length;
  // Members with nothing new to bill only clutter the table; one summary line is enough.
  const alreadyBilled = r.members.filter((m) => m.lines.length === 0 && m.skipped.every((x) => x.reason.includes('bereits')));
  const q = search.trim().toLowerCase();
  const shown = r.members
    .filter((m) => !alreadyBilled.includes(m))
    .filter((m) => filter === 'all' || (filter === 'warn' ? m.warnings.length > 0 : filter === 'off' ? m.lines.some((l) => excluded.has(l.key)) : m.warningCodes.includes(filter)))
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.membershipNumber.includes(q));
  const preview = r.status === 'preview';
  const editable = preview && canWrite;
  const step = r.status === 'posted' ? 2 : 0;
  const methods = Object.entries(clean.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.paymentMethod]: (acc[m.paymentMethod] ?? 0) + 1 }), {}))
    .map(([k, n]) => `${n} ${k === 'direct_debit' ? 'per Lastschrift mit Mandat' : k === 'transfer' ? 'per Überweisung' : k === 'cash' ? 'bar' : PAYMENT_METHOD_LABEL[k as keyof typeof PAYMENT_METHOD_LABEL]}`);
  const flagOf = (m: Member) => (isOff(m) ? 'abgewählt, kommt im nächsten Lauf wieder' : m.warningCodes.map((c, i) => (c === 'other' ? m.warnings[i] : CAUSE[c].what)).join(' · '));
  const title = r.status === 'cancelled' ? 'Aufgehobener Beitragslauf' : `Beitragslauf bis ${formatDate(r.until)}`;

  return (
    <FeesLayout>
      <p className="fr-crumb"><Link to="/beitraege/laeufe">← Alle Beitragsläufe</Link></p>
      <div className="fr-head">
        <div>
          <h2>{title}</h2>
          <p>Rechnungsdatum {formatDate(r.issueDate)}, fällig am {formatDate(r.dueDate)}. Berechnet alle Zeiträume, die bis {formatDate(r.until)} beginnen.</p>
        </div>
        {editable && <button className="btn btn-ghost btn-danger" disabled={busy} onClick={() => void act('cancel')}>Vorschau verwerfen</button>}
      </div>

      {r.status !== 'cancelled' && (
        <>
          <ol className="fr-steps" aria-label="Schritte des Beitragslaufs">
            {STEPS.map((label, i) => (
              <li key={label} data-state={i < step ? 'done' : i === step ? 'now' : undefined} aria-current={i === step ? 'step' : undefined}><span>{label}</span></li>
            ))}
          </ol>
          <p className="fr-steps-sm">Schritt {step + 1} von 5: <strong>{STEPS[step]}</strong>. Danach: {STEPS[step + 1]}.<span className="bar" aria-hidden style={{ ['--done' as string]: `${(step + 0.5) * 20}%` }} /></p>
        </>
      )}

      <dl className="fr-sumline">
        <div className="total"><dt>Summe</dt><dd>{euro(preview ? included.total : r.totals.totalCents)}</dd></div>
        <div><dt>Mitglieder</dt><dd>{r.totals.members}</dd></div>
        <div><dt>{preview ? 'Rechnungen' : 'Rechnungen ausgestellt'}</dt><dd>{preview ? included.invoices : r.invoiceCount}</dd></div>
        <div><dt>Nachberechnungen</dt><dd>{r.totals.catchUpLines}</dd></div>
      </dl>

      {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-4)' }}><strong>{error.problem.title}</strong> {error.problem.detail}{error.problem.type?.includes('stale-preview') && canWrite && <> <button className="btn" style={{ marginLeft: 'var(--s-2)' }} disabled={busy} onClick={() => void recreate()}>Vorschau neu erstellen</button></>}</div>}
      {fixed && <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-4)' }}>Zahlungsart gespeichert. Die Vorschau zeigt noch den alten Stand. <button className="btn" style={{ marginLeft: 'var(--s-2)' }} disabled={busy} onClick={() => void recreate()}>Vorschau neu erstellen</button></div>}

      {r.status === 'posted' && (
        <section className="fr-done" aria-labelledby="fr-done">
          <h3 id="fr-done">Ausgestellt am {new Date(r.postedAt!).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}: {r.invoiceCount === 1 ? '1 Rechnung' : `${r.invoiceCount} Rechnungen`}</h3>
          <div className="actions-inline">
            <Link className="btn" to={`/rechnungen?lauf=${r.id}`}>Rechnungen ansehen</Link>
            {canMail && <SendInvoiceMail feeRunId={r.id} label="Per E-Mail verschicken" />}
            <Link className="btn btn-ghost" to="/bank/lastschriften">Lastschriften einziehen</Link>
          </div>
          {canWrite && (
            <div className="fr-undo">
              <h4>Lauf aufheben</h4>
              {r.collectedInvoices > 0 ? (
                <p>Nicht mehr möglich: Für {r.collectedInvoices === 1 ? 'eine Rechnung' : `${r.collectedInvoices} Rechnungen`} ist schon Geld eingegangen, eine Lastschrift läuft oder sie ist ausgebucht. Storniere stattdessen einzelne Rechnungen unter „Rechnungen ansehen“.</p>
              ) : (
                <>
                  <p>Storniert alle {r.invoiceCount} Rechnungen dieses Laufs mit Stornorechnungen; beide bleiben mit ihren Nummern im Archiv. Die Zeiträume werden wieder frei und kommen im nächsten Lauf wieder. Möglich, solange für keine Rechnung Geld eingegangen ist.</p>
                  {confirmUndo
                    ? <div className="actions-inline"><button className="btn btn-danger" disabled={busy} aria-busy={busy} onClick={() => void act('cancel')}>Ja, {r.invoiceCount} Rechnungen stornieren</button><button className="btn btn-ghost" onClick={() => setConfirmUndo(false)}>Nein, behalten</button></div>
                    : <button className="btn" onClick={() => setConfirmUndo(true)}>Lauf aufheben …</button>}
                </>
              )}
            </div>
          )}
        </section>
      )}
      {r.status === 'cancelled' && <div className="alert alert-warn" style={{ marginBottom: 'var(--s-5)' }}>Dieser Lauf ist aufgehoben. {r.invoiceCount > 0 ? 'Seine Rechnungen sind storniert, die Zeiträume wieder frei.' : 'Es wurde nichts ausgestellt.'}</div>}

      {preview && billable.length > 0 && (
        <section aria-labelledby="fr-issues">
          <div className="fr-section-line"><h3 id="fr-issues">Vor dem Ausstellen klären</h3><span className="meta">Du kannst auch ohne Klärung ausstellen.</span></div>
          <ul className="fr-issues">
            {[...byCause].map(([code, ms]) => (
              <li key={code}>
                <span className="n">{ms.length}</span>
                <span className="what">{CAUSE[code].what}</span>
                <span className="why">{code === 'other' ? [...new Set(ms.flatMap((m) => m.warnings))].join(' ') : CAUSE[code].why} {names(ms)}</span>
                <span className="acts">
                  <button className="btn" aria-pressed={filter === code} onClick={() => { setFilter(filter === code ? 'all' : code); setLimit(PAGE); }}>{filter === code ? 'Alle zeigen' : 'Anzeigen'}</button>
                  {canWrite && code === 'no_payment_method' && <button className="btn" disabled={busy || fixed} onClick={() => void setTransfer(ms)}>Auf Überweisung setzen</button>}
                  {me.permissions.sepa === 'write' && me.permissions.communication === 'write' && code === 'no_mandate' && <button className="btn" onClick={() => setAskMandate(ms.map((m) => m.memberId))}>Mandat anfordern</button>}
                </span>
              </li>
            ))}
            <li data-ok><span className="n">{clean.length}</span><span className="what">Ohne Hinweis</span><span className="why">{methods.length ? `${methods.join(', ')}.` : 'Keine.'}</span></li>
          </ul>
          {askMandate && <MandateLetters kind="request" memberIds={askMandate} prompt={askMandate.length === 1 ? 'Mandatsformular per E-Mail schicken?' : `${askMandate.length} Mitgliedern das Mandatsformular schicken?`} canMail onClose={() => setAskMandate(undefined)} />}
        </section>
      )}

      {r.households.length > 0 && (
        <section className="fr-block" aria-labelledby="hh">
          <div className="fr-section-line"><h3 id="hh">Haushalte ({r.households.length})</h3><span className="meta">Eine Rechnung je Haushalt an die zahlende Person, mit dem Familienrabatt als eigener Position.</span></div>
          <ul className="timeline">
            {r.households.map((h) => (
              <li key={h.householdId} style={{ gridTemplateColumns: '1fr auto' }}>
                <span><span className="name">{h.name}</span> <span className="meta">· zahlt: {h.payerName} · {h.memberIds.length} Mitglieder · {h.label}</span></span>
                <span className="num">{h.discountCents ? `− ${euro(h.discountCents)}` : '–'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="fr-block" aria-labelledby="fr-pos">
        <div className="fr-section-line"><h3 id="fr-pos">Positionen</h3></div>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Positionen zeigen">
            <button aria-pressed={filter === 'all'} onClick={() => { setFilter('all'); setLimit(PAGE); }}>Alle {r.members.length - alreadyBilled.length}</button>
            <button aria-pressed={filter === 'warn' || filter in CAUSE} onClick={() => { setFilter('warn'); setLimit(PAGE); }}>Mit Hinweis {r.members.filter((m) => m.warnings.length > 0).length}</button>
            {editable && <button aria-pressed={filter === 'off'} onClick={() => { setFilter('off'); setLimit(PAGE); }}>Abgewählt {offCount}</button>}
          </div>
          <input className="input fr-search" type="search" aria-label="Positionen suchen" placeholder="Name oder Nummer" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE); }} />
        </div>
        <div className="table-wrap">
          <table className="table fr-table" aria-label="Vorschau">
            <thead><tr>
              {editable && <th className="cb" scope="col"><span className="sr-only">Berechnen</span></th>}
              <th scope="col">Mitglied</th><th scope="col" className="num hide-sm">Nr.</th><th scope="col">Position</th><th scope="col" className="hide-sm">Zahlung</th><th scope="col" className="num">Betrag</th>
            </tr></thead>
            <tbody>
              {shown.slice(0, limit).map((m) => (
                m.lines.length === 0 ? (
                  <tr key={m.memberId}>
                    {editable && <td className="cb" />}
                    <td><Link className="name" to={`/mitglieder/${m.memberId}`}>{m.name}</Link></td>
                    <td className="num hide-sm">{m.membershipNumber}</td>
                    <td colSpan={3} className="muted">{m.skipped[0]?.reason ?? 'Nichts abzurechnen.'}</td>
                  </tr>
                ) : m.lines.map((l, i) => {
                  const off = excluded.has(l.key);
                  return (
                    <tr key={l.key} data-off={off || undefined}>
                      {editable && <td className="cb"><input type="checkbox" checked={!off} onChange={(e) => toggle([l.key], e.target.checked)} aria-label={`${m.name}: ${l.text} berechnen`} /></td>}
                      <td>{i === 0 && <Link className="name" to={`/mitglieder/${m.memberId}`}>{m.name}</Link>}</td>
                      <td className="num hide-sm">{i === 0 && m.membershipNumber}</td>
                      <td>
                        {l.text}
                        {l.catchUp && <div className="fr-catchup"><span className="pill">Nachberechnung</span> <span className="meta">für {range(l.periodStart, l.periodEnd)}, der Zeitraum hat schon begonnen</span></div>}
                        <div className="meta hide-sm">{l.explanation}</div>
                        {i === 0 && <div className="meta fr-only-sm">{PAYMENT_METHOD_LABEL[m.paymentMethod]}{flagOf(m) && <span className="fr-flag"> · {flagOf(m)}</span>}</div>}
                      </td>
                      <td className="hide-sm">{i === 0 && <>{PAYMENT_METHOD_LABEL[m.paymentMethod]}{flagOf(m) && <div className={isOff(m) ? 'meta' : 'fr-flag'}>{flagOf(m)}</div>}</>}</td>
                      <td className="num">{euro(l.amountCents)}</td>
                    </tr>
                  );
                })
              ))}
              {shown.length === 0 && <tr><td colSpan={6} className="muted">Keine Positionen in dieser Ansicht.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="fr-table-foot">
          <span>{Math.min(limit, shown.length)} von {shown.length} Mitgliedern</span>
          {shown.length > limit && <button className="btn btn-ghost" onClick={() => setLimit(limit + PAGE)}>{Math.min(PAGE, shown.length - limit)} weitere zeigen</button>}
        </div>
        {alreadyBilled.length > 0 && <p className="meta" style={{ marginTop: 'var(--s-3)' }}>{alreadyBilled.length} weitere Mitglieder sind bis zum Stichtag schon abgerechnet: {alreadyBilled.map((m) => m.name).join(', ')}.</p>}
      </section>

      {editable && (
        <div className="fr-confirmbar">
          <p>
            {offCount > 0 && <>{offCount} {offCount === 1 ? 'Mitglied hat' : 'Mitglieder haben'} abgewählte Positionen, sie kommen im nächsten Lauf wieder. </>}
            Ausgestellte Rechnungen lassen sich nicht ändern, nur stornieren; den ganzen Lauf kannst Du aufheben, solange kein Geld eingegangen ist.
          </p>
          <button className="btn btn-primary" aria-busy={busy} disabled={busy || included.invoices === 0} onClick={() => void act('post')}>
            {included.invoices === 1 ? '1 Rechnung' : `${included.invoices} Rechnungen`} über {euro(included.total)} ausstellen
          </button>
        </div>
      )}
    </FeesLayout>
  );
}

interface ScheduleState { day: number | null; leadDays: number; setBy: string | null; lastRunOn: string | null }

/** Monthly automatic preview: set up by a treasurer, runs with their rights, posting still needs a click. */
function Schedule({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['fee-schedule'], queryFn: () => api<ScheduleState>('/fee-schedule') });
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  if (!data) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    setSaved(false);
    try {
      qc.setQueryData(['fee-schedule'], await api<ScheduleState>('/fee-schedule', { method: 'PUT', body: { day: f.get('day') ? Number(f.get('day')) : null, leadDays: Number(f.get('leadDays')) } }));
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.errors?.map((x) => x.message).join(' ') ?? err.problem.detail ?? err.problem.title) : 'Das hat nicht geklappt.');
    }
  }
  const state = data.day ? `Eingeschaltet: am ${data.day}. jeden Monats, eingerichtet von ${data.setBy ?? '–'}${data.lastRunOn ? `, zuletzt am ${formatDate(data.lastRunOn)}` : ''}.` : 'Ausgeschaltet.';
  return (
    <section aria-labelledby="schedule" style={{ marginBottom: 'var(--s-6)' }}>
      <h3 id="schedule" style={{ marginBottom: 'var(--s-2)' }}>Automatische Vorschau</h3>
      <p className="meta" style={{ maxWidth: '72ch', marginBottom: 'var(--s-3)' }}>OpenVerein erstellt einmal im Monat die Vorschau und schickt Dir den Link. Ausgestellt wird erst, wenn Du bestätigst.</p>
      <p style={{ marginBottom: 'var(--s-3)' }}>{state}</p>
      {canWrite && (
        <form className="age-rule" onSubmit={save} aria-label="Automatische Vorschau">
          <span>Am</span>
          <select name="day" className="select" aria-label="Tag im Monat" defaultValue={data.day ?? ''}>
            <option value="">nie</option>
            {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}.</option>)}
          </select>
          <span>jeden Monats, alle Zeiträume, die in den nächsten</span>
          <input name="leadDays" type="number" min={0} max={366} className="input" aria-label="Vorlauf in Tagen" defaultValue={data.leadDays} />
          <span>Tagen beginnen</span>
          <button className="btn">Speichern</button>
          {saved && <span className="meta" role="status">Gespeichert.</span>}
          {error && <span className="error" role="alert">{error}</span>}
        </form>
      )}
    </section>
  );
}
