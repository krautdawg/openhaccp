import { useEffect, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Check, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { euro } from '../../shared/fees.ts';
import { SPHERE_LABEL, SPHERES } from '../../shared/ledger.ts';
import type { BankRule, BankTx, ReceiptCandidate } from '../../shared/sepa.ts';
import type { InvoiceListItem } from '../../shared/invoices.ts';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { euroInput, parseEuro } from '../lib/money.ts';
import { useTitle } from '../lib/useTitle.ts';
import { BankLayout, BookBar } from './Bank.tsx';

const PAGE = 100;
const RETURN_TEXT: Record<string, string> = { AC01: 'IBAN fehlerhaft', AC04: 'Konto erloschen', AC06: 'Konto gesperrt', AM04: 'Konto nicht gedeckt', MD01: 'Kein gültiges Mandat', MD06: 'Widerspruch durch Zahler', MD07: 'Kontoinhaber verstorben', MS02: 'Widerspruch durch Zahler', MS03: 'Ohne Angabe von Gründen' };
const STATUS_LABEL = { unmatched: 'Offen', matched: 'Zugeordnet', booked: 'Gebucht', ignored: 'Abgehakt' } as const;
type Status = keyof typeof STATUS_LABEL;
type Act = (path: string, body: unknown, done?: string) => Promise<boolean>;
type LedgerAccount = { id: string; number: string; name: string; kind: string; hidden: boolean; retired: boolean };

const errText = (e: unknown) => (e instanceof ApiError ? [e.problem.title, e.problem.detail].filter(Boolean).join(' ') : String(e));
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));

function useLedgerAccounts(kind: 'income' | 'expense' | null, enabled = true) {
  const q = useQuery({ queryKey: ['ledger-accounts'], queryFn: () => api<LedgerAccount[]>('/ledger/accounts'), enabled });
  return (q.data ?? []).filter((a) => !a.hidden && !a.retired && (kind ? a.kind === kind : a.kind === 'income' || a.kind === 'expense'));
}

/** The second line's state on the right: what OpenVerein proposes, or what was done. */
function hintOf(t: BankTx): { text: string; k: string } {
  if (t.status === 'matched') return { text: t.receipt ? `Beleg ${t.receipt.supplier}` : t.allocations.map((a) => a.number).join(', ') || 'Rücklastschrift verbucht', k: '' };
  if (t.status === 'booked') return { text: `Buchung Nr. ${t.journalNumber}`, k: '' };
  if (t.status === 'ignored') return { text: t.note ?? 'Abgehakt', k: '' };
  if (t.returnReason) return { text: 'Rücklastschrift', k: 'return' };
  if (t.suggestions.length === 1) return { text: `Vorschlag: ${t.suggestions[0]!.number}`, k: 'match' };
  if (t.suggestions.length > 1) return { text: `${t.suggestions.length} Vorschläge`, k: 'match' };
  if (t.rule) return { text: `Regel: ${t.rule.name}`, k: 'match' };
  return { text: 'Kein Vorschlag', k: '' };
}

export function Reconciliation({ me }: { me: Me }) {
  useTitle('Abgleich');
  const qc = useQueryClient();
  const canWrite = me.permissions.banking === 'write' && me.permissions.invoices === 'write';
  // Booking without invoice goes into the ledger: needs ledger rights too.
  const canBook = me.permissions.banking === 'write' && me.permissions.ledger === 'write';
  const [status, setStatus] = useState<Status>('unmatched');
  const txs = useInfiniteQuery({
    queryKey: ['bank-tx', status],
    queryFn: ({ pageParam }) => api<BankTx[]>(`/bank-transactions?status=${status}&limit=${PAGE}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === PAGE ? all.length * PAGE : undefined),
  });
  const imports = useQuery({ queryKey: ['bank-imports'], queryFn: () => api<unknown[]>('/bank-imports') });
  const [currentId, setCurrentId] = useState<string | null>(null);
  // Phones show the list or the decision, never both.
  const [detailOpen, setDetailOpen] = useState(false);
  const [message, setMessage] = useState<string>();
  const [done, setDone] = useState<{ id: string; label: string } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Pages can overlap by a row after a movement leaves the list; the first copy wins.
  const list = [...new Map((txs.data?.pages.flat() ?? []).map((t) => [t.id, t])).values()];
  const index = Math.max(0, list.findIndex((t) => t.id === currentId));
  const current = list[index];
  const selectable = canBook && status === 'unmatched';

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['bank-tx'] }), qc.invalidateQueries({ queryKey: ['invoices'] }), qc.invalidateQueries({ queryKey: ['bank-accounts'] }), qc.invalidateQueries({ queryKey: ['bank-rules'] }), qc.invalidateQueries({ queryKey: ['receipts'] }), qc.invalidateQueries({ queryKey: ['receipt-candidates'] }), qc.invalidateQueries({ queryKey: ['journal'] })]);

  const act: Act = async (path, body, doneLabel) => {
    setMessage(undefined);
    const id = current?.id;
    try {
      await api(path, { method: 'POST', body });
      // The next movement takes the place of the one just handled.
      const next = list[index + 1] ?? list[index - 1];
      if (doneLabel && id) setDone({ id, label: doneLabel });
      setCurrentId(next?.id ?? null);
      setSelected(new Set());
      await refresh();
      return true;
    } catch (err) {
      setMessage(errText(err));
      return false;
    }
  };

  async function undo() {
    if (!done) return;
    setMessage(undefined);
    try {
      await api(`/bank-transactions/${done.id}/unmatch`, { method: 'POST', body: {} });
      setCurrentId(done.id);
      setDone(null);
      await refresh();
    } catch (err) {
      setMessage(errText(err));
    }
  }

  // Keys: J/K next and previous, Enter takes the first exact suggestion, Z undoes the last assignment.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if ((e.key === 'j' || e.key === 'k') && list.length) {
        const next = list[Math.min(list.length - 1, Math.max(0, index + (e.key === 'j' ? 1 : -1)))]!;
        setCurrentId(next.id);
        document.getElementById(`tx-${next.id}`)?.focus();
      } else if (e.key === 'z' && done) void undo();
      else if (e.key === 'Enter' && canWrite && current?.status === 'unmatched' && e.target === document.body) {
        const best = current.suggestions[0];
        if (best && best.openCents === current.amountCents) void act(`/bank-transactions/${current.id}/allocate`, { allocations: [{ invoiceId: best.invoiceId, amountCents: current.amountCents }] }, `${current.counterpartyName ?? 'Zahlung'} zu ${best.number} zugeordnet.`);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const chosen = list.filter((t) => selected.has(t.id));
  const empty = txs.data && list.length === 0;
  const firstImport = imports.data?.length === 0;

  return (
    <BankLayout me={me}>
      <div className="recon" data-detail={detailOpen && !!current}>
        <div className="recon-list">
          <div className="toolbar">
            <div className="segmented" role="group" aria-label="Ansicht">
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <button key={s} aria-pressed={status === s} onClick={() => { setStatus(s); setSelected(new Set()); setCurrentId(null); setDetailOpen(false); }}>{STATUS_LABEL[s]}{s === status && txs.data ? ` ${list.length}${txs.hasNextPage ? '+' : ''}` : ''}</button>)}
            </div>
            <span style={{ flex: 1 }} />
            {canWrite && status === 'unmatched' && !empty && <button className="btn" onClick={() => void act('/bank-transactions/match', {})}>Automatisch abgleichen</button>}
          </div>
          {done && (
            <p className="recon-done" role="status">
              <span><Check size={16} aria-hidden /> {done.label}</span>
              <button className="linklike" onClick={() => void undo()}>Rückgängig</button>
            </p>
          )}
          {message && !detailOpen && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-3)' }}>{message}</div>}
          {selectable && chosen.length > 0 && <BookBar chosen={chosen} act={(p, b) => act(p, b).then(() => undefined)} />}
          {empty ? (
            <div className="table-wrap">
              {status === 'unmatched' && firstImport ? (
                <div className="empty-state">
                  <h3>Lies den ersten Kontoauszug ein.</h3>
                  <p>Lade im Online-Banking den Auszug als CAMT-Datei (XML) oder CSV herunter. Danach stehen die Umsätze hier zum Zuordnen bereit, und was eindeutig ist, ordnet OpenVerein gleich selbst zu.</p>
                  <Link className="btn btn-primary" to="/bank"><Upload size={16} aria-hidden /> Kontoauszug einlesen</Link>
                </div>
              ) : (
                <div className="empty-state"><h3>{status === 'unmatched' ? 'Alles abgeglichen.' : 'Keine Umsätze.'}</h3><p>{status === 'unmatched' ? 'Jeder eingelesene Umsatz ist zugeordnet, gebucht oder abgehakt.' : 'Hier erscheinen Umsätze, sobald Du sie zuordnest.'}</p></div>
              )}
            </div>
          ) : (
            <ul className="txlist" aria-label="Kontobewegungen">
              {list.map((t) => {
                const hint = hintOf(t);
                return (
                  <li key={t.id} data-current={t.id === current?.id || undefined}>
                    {selectable && <input type="checkbox" aria-label={`${formatDate(t.bookingDate)} ${t.counterpartyName ?? ''} ${euro(t.amountCents)} auswählen`} checked={selected.has(t.id)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} />}
                    <button id={`tx-${t.id}`} className="txrow" aria-current={t.id === current?.id || undefined} onClick={() => { setCurrentId(t.id); setDetailOpen(true); setMessage(undefined); }}>
                      <span className="who">{t.counterpartyName ?? '—'}</span>
                      <span className="amt" data-neg={t.amountCents < 0 || undefined}>{euro(t.amountCents)}</span>
                      <span className="purpose"><span className="num">{formatDate(t.bookingDate)}</span> · {t.remittance || '—'}</span>
                      <span className="hint" data-k={hint.k}>{hint.text}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {txs.hasNextPage && <div className="actions-row"><button className="btn" onClick={() => void txs.fetchNextPage()} aria-busy={txs.isFetchingNextPage}>Weitere laden</button></div>}
        </div>
        {current && (
          <section className="txdetail" aria-label="Umsatz zuordnen">
            <button className="recon-back" onClick={() => setDetailOpen(false)}><ChevronLeft size={16} aria-hidden /> {STATUS_LABEL[status]}, Umsatz {index + 1} von {list.length}</button>
            <TxDetail key={current.id} t={current} canWrite={canWrite} canBook={canBook} act={act} next={list[index + 1]} />
            {message && detailOpen && <div className="alert alert-error" role="alert" style={{ margin: '0 var(--s-5) var(--s-4)' }}>{message}</div>}
          </section>
        )}
      </div>
    </BankLayout>
  );
}

type Option = 'search' | 'receipt' | 'split' | 'book' | 'ignore' | 'return' | null;

function TxDetail({ t, canWrite, canBook, act, next }: { t: BankTx; canWrite: boolean; canBook: boolean; act: Act; next?: BankTx }) {
  const [option, setOption] = useState<Option>(null);
  const [remember, setRemember] = useState(false);
  const [prefill, setPrefill] = useState<{ invoiceId: string; amountCents: number } | null>(null);
  const incoming = t.amountCents > 0;
  const who = t.counterpartyName ?? 'Zahlung';
  const allocate = (invoiceId: string, number: string) => act(`/bank-transactions/${t.id}/allocate`, { allocations: [{ invoiceId, amountCents: t.amountCents }], remember: remember || undefined }, `${who} zu ${number} zugeordnet.`);
  const toggle = (o: Option) => setOption(option === o ? null : o);

  return (
    <>
      <div className="txhead">
        <h2>{who}</h2>
        <span className="big" data-neg={t.amountCents < 0 || undefined}>{euro(t.amountCents)}</span>
        <p><span className="num">{formatDate(t.bookingDate)}</span>{t.remittance && <> · „{t.remittance}“</>}{t.counterpartyIbanMasked && <> · <span className="num">{t.counterpartyIbanMasked}</span></>}</p>
        {t.returnReason && <p className="txreturn">Rücklastschrift: {RETURN_TEXT[t.returnReason] ?? t.returnReason}</p>}
      </div>
      <div className="txbody">
        {t.status !== 'unmatched' ? (
          <Settled t={t} canWrite={canWrite} canBook={canBook} act={act} />
        ) : (
          <>
            {t.rule && canBook && (
              <div className="txrule">
                <div><strong>Regel „{t.rule.name}“</strong><div className="meta">Buchen auf {t.rule.accountLabel}{t.rule.sphere ? ` · ${SPHERE_LABEL[t.rule.sphere]}` : ''}</div></div>
                <button className="btn btn-primary" onClick={() => void act('/bank-transactions/book', { transactionIds: [t.id], accountId: t.rule!.accountId, sphere: t.rule!.sphere ?? undefined, costCenterId: t.rule!.costCenterId }, `${who} nach Regel „${t.rule!.name}“ gebucht.`)}>Buchen wie Regel</button>
              </div>
            )}
            {incoming && canWrite && (
              <>
                <h3>Passende Rechnungen</h3>
                {t.suggestions.length === 0 ? <p className="muted" style={{ marginBottom: 'var(--s-4)' }}>Kein Vorschlag. Such die Rechnung unten nach Name, Nummer oder Betrag.</p> : (
                  <ul className="cands">
                    {t.suggestions.map((s, i) => {
                      const rest = s.openCents - t.amountCents;
                      return (
                        <li key={s.invoiceId}>
                          <span className="inv">{s.recipientName} <span className="num">· {s.number} · offen {euro(s.openCents)}</span></span>
                          <ul className="reasons">
                            {s.reasons.map((r) => <li key={r}><Check size={14} aria-hidden className="ok" /> {r}</li>)}
                            {rest > 0 && <li data-no>{euro(rest)} blieben offen</li>}
                            {rest < 0 && <li data-no>{euro(-rest)} mehr als offen</li>}
                          </ul>
                          {rest < 0 ? (
                            <button className="btn" onClick={() => { setPrefill({ invoiceId: s.invoiceId, amountCents: s.openCents }); setOption('split'); }}>Aufteilen …</button>
                          ) : (
                            <button className={i === 0 && rest === 0 ? 'btn btn-primary' : 'btn'} onClick={() => void allocate(s.invoiceId, s.number)}>{rest > 0 ? 'Teilweise zuordnen' : 'Zuordnen'}</button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {t.counterpartyIbanMasked && <label className="check remember"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Künftig Zahlungen von diesem Konto der gewählten Person und ihrem Haushalt vorschlagen</label>}
              </>
            )}
            <h3>Etwas anderes</h3>
            <div className="others">
              {incoming && canWrite && <Opt open={option === 'search'} onClick={() => toggle('search')} label="Andere Rechnung suchen" aside="Name, Nummer oder Betrag" />}
              {option === 'search' && <InvoiceSearch t={t} onPick={(inv) => (inv.openCents >= t.amountCents ? allocate(inv.id, inv.number ?? '') : (setPrefill({ invoiceId: inv.id, amountCents: inv.openCents }), setOption('split')))} />}
              {!incoming && canBook && <Opt open={option === 'receipt'} onClick={() => toggle('receipt')} label="Beleg zuordnen" aside="Lieferant, Nummer oder Betrag" />}
              {option === 'receipt' && <ReceiptPicker t={t} act={act} />}
              {(incoming ? canWrite : canBook) && <Opt open={option === 'split'} onClick={() => toggle('split')} label={incoming ? 'Auf mehrere Rechnungen oder Konten aufteilen' : 'Auf mehrere Konten aufteilen'} />}
              {option === 'split' && <SplitEditor t={t} canBook={canBook} canWrite={canWrite} prefill={prefill} act={act} />}
              {canBook && <Opt open={option === 'book'} onClick={() => toggle('book')} label="Ohne Rechnung buchen" aside={incoming ? 'Spende, Zuschuss, Sonstiges' : 'Miete, Gebühren, Material'} />}
              {option === 'book' && <BookOne t={t} act={act} />}
              {!incoming && canWrite && <Opt open={option === 'return'} onClick={() => toggle('return')} label="Als Rücklastschrift buchen" aside="Einzugsposition angeben" />}
              {option === 'return' && (
                <form className="optform" onSubmit={(e) => { e.preventDefault(); void act(`/bank-transactions/${t.id}/return`, { endToEndId: new FormData(e.currentTarget).get('e2e') }); }}>
                  <Field label="End-to-End-Referenz der Lastschrift" name="e2e" defaultValue={t.endToEndId ?? ''} placeholder="OV…" />
                  <button className="btn btn-primary">Als Rücklastschrift buchen</button>
                </form>
              )}
              <Opt open={option === 'ignore'} onClick={() => toggle('ignore')} label="Abhaken, gehört nicht in die Buchhaltung" />
              {option === 'ignore' && (
                <form className="optform" onSubmit={(e) => { e.preventDefault(); void act(`/bank-transactions/${t.id}/ignore`, { note: new FormData(e.currentTarget).get('note') }, `${who} abgehakt.`); }}>
                  <Field label="Notiz" name="note" required minLength={2} placeholder="z. B. Umbuchung zwischen eigenen Konten" />
                  <button className="btn btn-primary">Abhaken</button>
                </form>
              )}
            </div>
          </>
        )}
      </div>
      <div className="txfoot">
        <span className="keys"><kbd>J</kbd><kbd>K</kbd> nächster, voriger · <kbd>Enter</kbd> passenden Vorschlag zuordnen · <kbd>Z</kbd> rückgängig</span>
        {next && <span>Danach geht es mit {next.counterpartyName ?? 'dem nächsten Umsatz'} weiter.</span>}
      </div>
    </>
  );
}

function Opt({ open, onClick, label, aside }: { open: boolean; onClick: () => void; label: string; aside?: string }) {
  return (
    <button type="button" className="opt" aria-expanded={open} onClick={onClick}>
      {label}
      <span>{aside && <span className="aside">{aside}</span>}<ChevronRight size={16} aria-hidden /></span>
    </button>
  );
}

/** What was done with a handled movement, and the way back. */
function Settled({ t, canWrite, canBook, act }: { t: BankTx; canWrite: boolean; canBook: boolean; act: Act }) {
  const undo = () => act(`/bank-transactions/${t.id}/unmatch`, {});
  return (
    <div className="settled">
      {t.allocations.length > 0 && <><h3>Zugeordnet</h3><ul className="cands">{t.allocations.map((a) => <li key={a.invoiceId}><span className="inv"><Link to={`/rechnungen/${a.invoiceId}`}>{a.number}</Link> <span className="num">· {euro(a.amountCents)}</span></span></li>)}</ul></>}
      {t.receipt && <><h3>Beleg</h3><ul className="cands"><li><span className="inv"><Link to="/buchhaltung/belege">{t.receipt.supplier}</Link>{t.receipt.number && <span className="num"> · {t.receipt.number}</span>}</span></li></ul></>}
      {t.status === 'matched' && t.allocations.length === 0 && !t.receipt && <p>Rücklastschrift verbucht.</p>}
      {t.status === 'booked' && <p>Gebucht als Buchung Nr. {t.journalNumber}.</p>}
      {t.status === 'ignored' && <p>Abgehakt: {t.note}</p>}
      <div className="actions-row">
        {t.status === 'booked' && canBook && <button className="btn" onClick={() => void undo()}>Stornieren</button>}
        {t.receipt && canBook && <button className="btn" onClick={() => void undo()}>Zuordnung aufheben</button>}
        {t.status === 'matched' && t.allocations.length > 0 && canWrite && <button className="btn" onClick={() => void undo()}>Zuordnung aufheben</button>}
        {t.status === 'ignored' && <button className="btn" onClick={() => void undo()}>Wieder öffnen</button>}
      </div>
    </div>
  );
}

function InvoiceSearch({ t, onPick }: { t: BankTx; onPick: (inv: InvoiceListItem) => void }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const res = useQuery({ queryKey: ['invoices', 'open-search', term], queryFn: () => api<{ items: InvoiceListItem[] }>(`/invoices?status=open&limit=20${term ? `&q=${encodeURIComponent(term)}` : ''}`), enabled: term !== '' });
  const items = (res.data?.items ?? []).filter((i) => i.kind !== 'credit_note');
  return (
    <div className="optform">
      <form className="inline-edit" role="search" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }}>
        <label className="sr-only" htmlFor={`q-${t.id}`}>Offene Rechnung suchen</label>
        <input id={`q-${t.id}`} className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Rechnungsnummer oder Betrag" autoFocus style={{ flex: 1 }} />
        <button className="btn">Suchen</button>
      </form>
      {term && res.data && (items.length === 0 ? <p className="muted">Keine offene Rechnung gefunden.</p> : (
        <ul className="cands">
          {items.map((i) => (
            <li key={i.id}>
              <span className="inv">{i.recipientName} <span className="num">· {i.number} · offen {euro(i.openCents)}</span></span>
              <button className="btn" onClick={() => onPick(i)}>{i.openCents >= t.amountCents ? (i.openCents > t.amountCents ? 'Teilweise zuordnen' : 'Zuordnen') : 'Aufteilen …'}</button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

/** Outgoing movement → supplier receipt: same amount first; an open receipt is paid on the booking date. */
function ReceiptPicker({ t, act }: { t: BankTx; act: Act }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const res = useQuery({ queryKey: ['receipt-candidates', t.id, term], queryFn: () => api<ReceiptCandidate[]>(`/bank-transactions/${t.id}/receipt-candidates${term ? `?q=${encodeURIComponent(term)}` : ''}`) });
  const amount = -t.amountCents;
  return (
    <div className="optform">
      <form className="inline-edit" role="search" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }}>
        <label className="sr-only" htmlFor={`rq-${t.id}`}>Beleg suchen</label>
        <input id={`rq-${t.id}`} className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Lieferant, Belegnummer oder Betrag" style={{ flex: 1 }} />
        <button className="btn">Suchen</button>
      </form>
      {res.data && (res.data.length === 0 ? <p className="muted">Kein passender Beleg. Erfasse ihn unter Buchhaltung → Belege.</p> : (
        <ul className="cands">
          {res.data.map((r) => (
            <li key={r.id}>
              <span className="inv">{r.supplier} <span className="num">· {[r.number, formatDate(r.receiptDate), euro(r.totalCents)].filter(Boolean).join(' · ')}</span></span>
              <ul className="reasons">
                {r.totalCents === amount ? <li><Check size={14} aria-hidden className="ok" /> Betrag passt genau</li> : <li data-no>Betrag weicht ab</li>}
                <li>{r.status === 'open' ? 'Offen: wird zum Buchungstag bezahlt gebucht' : 'Schon über dieses Konto bezahlt'}</li>
              </ul>
              {r.totalCents === amount && <button className="btn" onClick={() => void act(`/bank-transactions/${t.id}/receipt`, { receiptId: r.id }, `${t.counterpartyName ?? 'Ausgabe'} zu Beleg ${r.supplier} zugeordnet.`)}>Zuordnen</button>}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

type Part = { key: number; kind: 'invoice' | 'account'; ref: string; amount: string; sphere: string };

/** Parts of one movement; the rest must be zero before it can be saved (the server checks again). */
function SplitEditor({ t, canBook, canWrite, prefill, act }: { t: BankTx; canBook: boolean; canWrite: boolean; prefill: { invoiceId: string; amountCents: number } | null; act: Act }) {
  const incoming = t.amountCents > 0;
  const total = Math.abs(t.amountCents);
  const accounts = useLedgerAccounts(incoming ? 'income' : 'expense', canBook);
  const invoices = useQuery({ queryKey: ['invoices', 'open-all'], queryFn: () => api<{ items: InvoiceListItem[] }>('/invoices?status=open&limit=200'), enabled: incoming && canWrite });
  const options = [...new Map([...t.suggestions.map((s) => [s.invoiceId, `${s.number} · ${s.recipientName} · offen ${euro(s.openCents)}`] as const), ...(invoices.data?.items ?? []).filter((i) => i.kind !== 'credit_note').map((i) => [i.id, `${i.number} · ${i.recipientName} · offen ${euro(i.openCents)}`] as const)])];
  const first = (): Part => (prefill ? { key: 0, kind: 'invoice', ref: prefill.invoiceId, amount: euroInput(prefill.amountCents), sphere: '' } : { key: 0, kind: incoming && canWrite ? 'invoice' : 'account', ref: '', amount: '', sphere: '' });
  const [parts, setParts] = useState<Part[]>(() => [first(), { key: 1, kind: canBook ? 'account' : 'invoice', ref: '', amount: '', sphere: '' }]);
  const cents = parts.map((p) => parseEuro(p.amount) ?? 0);
  const rest = total - cents.reduce((s, c) => s + c, 0);
  const set = (key: number, v: Partial<Part>) => setParts((ps) => ps.map((p) => (p.key === key ? { ...p, ...v } : p)));
  const kinds = [incoming && canWrite && 'invoice', canBook && 'account'].filter(Boolean) as Part['kind'][];

  function submit(e: FormEvent) {
    e.preventDefault();
    const used = parts.filter((p) => p.ref && parseEuro(p.amount));
    void act(`/bank-transactions/${t.id}/split`, {
      allocations: used.filter((p) => p.kind === 'invoice').map((p) => ({ invoiceId: p.ref, amountCents: parseEuro(p.amount) })),
      postings: used.filter((p) => p.kind === 'account').map((p) => ({ accountId: p.ref, amountCents: parseEuro(p.amount), sphere: p.sphere || undefined })),
    }, `${t.counterpartyName ?? 'Umsatz'} auf ${used.length} Teile aufgeteilt.`);
  }

  return (
    <form className="optform split-editor" onSubmit={submit} aria-label="Aufteilen">
      {parts.map((p, i) => (
        <fieldset key={p.key} className="split-part">
          <legend className="sr-only">Teil {i + 1}</legend>
          {kinds.length > 1 && (
            <select className="select split-kind" aria-label={`Teil ${i + 1}: Art`} value={p.kind} onChange={(e) => set(p.key, { kind: e.target.value as Part['kind'], ref: '' })}>
              <option value="invoice">Rechnung</option>
              <option value="account">Konto</option>
            </select>
          )}
          <select className="select" aria-label={`Teil ${i + 1}: ${p.kind === 'invoice' ? 'Rechnung' : 'Konto'}`} value={p.ref} onChange={(e) => set(p.key, { ref: e.target.value })}>
            <option value="">{p.kind === 'invoice' ? 'Rechnung wählen …' : 'Konto wählen …'}</option>
            {p.kind === 'invoice' ? options.map(([id, label]) => <option key={id} value={id}>{label}</option>) : accounts.map((a) => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}
          </select>
          {p.kind === 'account' && (
            <select className="select" aria-label={`Teil ${i + 1}: Sphäre`} value={p.sphere} onChange={(e) => set(p.key, { sphere: e.target.value })}>
              <option value="">Sphäre des Kontos</option>
              {SPHERES.map((s) => <option key={s} value={s}>{SPHERE_LABEL[s]}</option>)}
            </select>
          )}
          <span className="split-amount">
            <input className="input num" inputMode="decimal" aria-label={`Teil ${i + 1}: Betrag in Euro`} value={p.amount} placeholder={rest > 0 ? euroInput(rest) : '0,00'} onChange={(e) => set(p.key, { amount: e.target.value })} onFocus={() => !p.amount && rest > 0 && set(p.key, { amount: euroInput(rest) })} />
            {parts.length > 1 && <button type="button" className="linklike" onClick={() => setParts((ps) => ps.filter((x) => x.key !== p.key))}>Entfernen</button>}
          </span>
        </fieldset>
      ))}
      <div className="split-foot">
        <button type="button" className="linklike" onClick={() => setParts((ps) => [...ps, { key: Math.max(...ps.map((x) => x.key)) + 1, kind: kinds[0]!, ref: '', amount: rest > 0 ? euroInput(rest) : '', sphere: '' }])}>Teil hinzufügen</button>
        <span className="num" data-off={rest !== 0 || undefined} role="status">{rest === 0 ? 'Geht auf' : rest > 0 ? `Noch ${euro(rest)} offen` : `${euro(-rest)} zu viel`}</span>
      </div>
      <button className="btn btn-primary" disabled={rest !== 0 || parts.some((p) => !p.ref && parseEuro(p.amount))}>Aufteilen und speichern</button>
    </form>
  );
}

/** Books one movement without invoice; can remember the counterparty as a rule. */
function BookOne({ t, act }: { t: BankTx; act: Act }) {
  const incoming = t.amountCents > 0;
  const accounts = useLedgerAccounts(incoming ? 'income' : 'expense');
  const [learn, setLearn] = useState(false);
  const qc = useQueryClient();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const target = { accountId: String(f.get('accountId')), sphere: (f.get('sphere') as string) || undefined };
    if (!(await act('/bank-transactions/book', { transactionIds: [t.id], ...target }, `${t.counterpartyName ?? 'Umsatz'} gebucht.`))) return;
    if (learn && t.counterpartyName) {
      await api('/bank-rules', { method: 'POST', body: { name: t.counterpartyName.slice(0, 100), counterpartyContains: t.counterpartyName.slice(0, 140), ...target } }).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ['bank-rules'] });
    }
  }
  return (
    <form className="optform" onSubmit={(e) => void submit(e)} aria-label="Ohne Rechnung buchen">
      <div className="form-row">
        <div className="field">
          <label htmlFor={`acc-${t.id}`}>{incoming ? 'Einnahmenkonto' : 'Ausgabenkonto'}</label>
          <select id={`acc-${t.id}`} name="accountId" className="select" required defaultValue="">
            <option value="" disabled>Konto wählen …</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`sph-${t.id}`}>Sphäre</label>
          <select id={`sph-${t.id}`} name="sphere" className="select" defaultValue="">
            <option value="">Sphäre des Kontos</option>
            {SPHERES.map((s) => <option key={s} value={s}>{SPHERE_LABEL[s]}</option>)}
          </select>
        </div>
      </div>
      {t.counterpartyName && <label className="check"><input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} /> Als Regel merken: Umsätze von „{t.counterpartyName}“ so vorschlagen</label>}
      <button className="btn btn-primary">Buchen</button>
    </form>
  );
}

// ---------- Rules ----------

type Preview = { id: string; bookingDate: string; amountCents: number; counterpartyName: string | null; remittance: string };

export function BankRules({ me }: { me: Me }) {
  useTitle('Buchungsregeln');
  const qc = useQueryClient();
  const canWrite = me.permissions.banking === 'write';
  const canBook = canWrite && me.permissions.ledger === 'write';
  const rules = useQuery({ queryKey: ['bank-rules'], queryFn: () => api<BankRule[]>('/bank-rules') });
  const [editing, setEditing] = useState<BankRule | 'new' | null>(null);
  const [message, setMessage] = useState<string>();

  async function remove(r: BankRule) {
    setMessage(undefined);
    try {
      await api(`/bank-rules/${r.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['bank-rules'] });
    } catch (err) {
      setMessage(errText(err));
    }
  }

  return (
    <BankLayout me={me}>
      <p className="muted rules-intro">Regeln schlagen für wiederkehrende Umsätze ein Konto vor, oder die Rechnungen einer zahlenden Person. Gebucht wird nur mit Deinem Klick, außer Du schaltest „Automatisch buchen“ ein; dann bucht OpenVerein neu eingelesene Umsätze selbst, und Du kannst jede Buchung stornieren.</p>
      {message && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--s-3)' }}>{message}</div>}
      {rules.data?.length === 0 && editing === null ? (
        <div className="table-wrap"><div className="empty-state"><h3>Noch keine Regel.</h3><p>Leg eine Regel an, etwa „Sparkasse → Kontoführung“, oder hak beim Buchen im Abgleich „Als Regel merken“ an.</p>{canWrite && <button className="btn btn-primary" onClick={() => setEditing('new')}>Regel anlegen</button>}</div></div>
      ) : (
        <ul className="txlist rulelist" aria-label="Buchungsregeln">
          {rules.data?.map((r) => (
            <li key={r.id}>
              <div className="rule-row">
                <span className="who">{r.name}</span>
                <span className="hint">{r.accountId ? `${r.accountLabel}${r.autoBook ? ' · bucht automatisch' : ''}` : `Zahler:in: ${r.personName ?? '—'}`}</span>
                <span className="purpose">{[r.counterpartyContains && `Gegenpartei enthält „${r.counterpartyContains}“`, r.ibanMasked && `IBAN ${r.ibanMasked}`, r.purposeContains && `Zweck enthält „${r.purposeContains}“`].filter(Boolean).join(' · ')}</span>
                {canWrite && <span className="rule-actions">{r.accountId && <button className="linklike" onClick={() => setEditing(r)}>Ändern</button>}<button className="linklike" onClick={() => void remove(r)}>Löschen</button></span>}
              </div>
              {editing !== 'new' && editing?.id === r.id && <RuleForm rule={r} canBook={canBook} onDone={() => setEditing(null)} />}
            </li>
          ))}
        </ul>
      )}
      {canWrite && editing === null && rules.data && rules.data.length > 0 && <div className="actions-row"><button className="btn" onClick={() => setEditing('new')}>Regel anlegen</button></div>}
      {editing === 'new' && <RuleForm canBook={canBook} onDone={() => setEditing(null)} />}
    </BankLayout>
  );
}

function RuleForm({ rule, canBook, onDone }: { rule?: BankRule; canBook: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const accounts = useLedgerAccounts(null);
  const [error, setError] = useState<ApiError>();
  const [preview, setPreview] = useState<Preview[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const body = (form: HTMLFormElement) => {
    const f = new FormData(form);
    const s = (k: string) => String(f.get(k) ?? '').trim() || null;
    return { name: s('name'), counterpartyContains: s('counterpartyContains'), purposeContains: s('purposeContains'), iban: s('iban'), accountId: s('accountId'), sphere: s('sphere'), autoBook: f.get('autoBook') === 'on' };
  };

  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const b = body(e.currentTarget);
    setError(undefined);
    setBusy(true);
    try {
      if (submitter?.value === 'preview') {
        const rows = await api<Preview[]>('/bank-rules/preview', { method: 'POST', body: { ...b, name: b.name ?? 'Vorschau' } });
        setPreview(rows);
        setPick(new Set(rows.map((r) => r.id)));
        return;
      }
      await api(rule ? `/bank-rules/${rule.id}` : '/bank-rules', { method: rule ? 'PUT' : 'POST', body: b });
      if (preview && pick.size && b.accountId) await api('/bank-transactions/book', { method: 'POST', body: { transactionIds: [...pick], accountId: b.accountId, sphere: b.sphere ?? undefined } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['bank-rules'] }), qc.invalidateQueries({ queryKey: ['bank-tx'] })]);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  const total = preview?.filter((p) => pick.has(p.id)).reduce((s, p) => s + p.amountCents, 0) ?? 0;
  return (
    <form className="inline-form rule-form" noValidate onSubmit={(e) => void run(e)} onChange={(e) => preview && !(e.target as HTMLElement).closest('.rule-preview') && setPreview(null)} aria-label={rule ? `Regel ${rule.name} ändern` : 'Neue Regel'}>
      {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
      <Field label="Name" name="name" defaultValue={rule?.name} placeholder="z. B. Kontoführung" error={error?.fieldError('name')} />
      <fieldset className="rule-when">
        <legend>Wenn (alle Angaben müssen passen)</legend>
        <div className="form-row">
          <Field label="Gegenpartei enthält" name="counterpartyContains" defaultValue={rule?.counterpartyContains ?? ''} placeholder="z. B. Sparkasse" error={error?.fieldError('counterpartyContains')} />
          <Field label="Verwendungszweck enthält" name="purposeContains" defaultValue={rule?.purposeContains ?? ''} placeholder="z. B. Hallenmiete" error={error?.fieldError('purposeContains')} />
        </div>
        {rule?.ibanMasked ? <p className="meta">IBAN {rule.ibanMasked} bleibt Bedingung.</p> : <Field label="IBAN der Gegenpartei (optional)" name="iban" error={error?.fieldError('iban')} />}
      </fieldset>
      <fieldset className="rule-when">
        <legend>Dann buchen auf</legend>
        <div className="form-row">
          <div className="field">
            <label htmlFor="rule-acc">Konto</label>
            <select id="rule-acc" name="accountId" className="select" defaultValue={rule?.accountId ?? ''} aria-invalid={!!error?.fieldError('accountId') || undefined}>
              <option value="" disabled>Konto wählen …</option>
              <optgroup label="Einnahmen">{accounts.filter((a) => a.kind === 'income').map((a) => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}</optgroup>
              <optgroup label="Ausgaben">{accounts.filter((a) => a.kind === 'expense').map((a) => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}</optgroup>
            </select>
            {error?.fieldError('accountId') && <span className="error" role="alert">{error.fieldError('accountId')}</span>}
          </div>
          <div className="field">
            <label htmlFor="rule-sph">Sphäre</label>
            <select id="rule-sph" name="sphere" className="select" defaultValue={rule?.sphere ?? ''}>
              <option value="">Sphäre des Kontos</option>
              {SPHERES.map((s) => <option key={s} value={s}>{SPHERE_LABEL[s]}</option>)}
            </select>
          </div>
        </div>
        {canBook && <label className="check"><input type="checkbox" name="autoBook" defaultChecked={rule?.autoBook} /> Automatisch buchen, wenn ein neuer Auszug eingelesen wird</label>}
      </fieldset>
      {preview && (
        <section className="rule-preview" aria-label="Vorschau">
          <h3>{preview.length === 0 ? 'Kein offener Umsatz passt.' : `${preview.length} offene Umsätze passen`}</h3>
          {preview.length > 0 && (
            <ul className="check-list">
              {preview.map((p) => (
                <li key={p.id}><label className="check"><input type="checkbox" checked={pick.has(p.id)} onChange={() => setPick((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} /> <span className="num">{formatDate(p.bookingDate)}</span> {p.counterpartyName} · {p.remittance} · <span className="num">{euro(p.amountCents)}</span></label></li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" name="action" value="save" aria-busy={busy}>{preview && pick.size && canBook ? `Speichern und ${pick.size} Umsätze über ${euro(total)} buchen` : 'Speichern'}</button>
        <button className="btn" name="action" value="preview">Vorschau</button>
        <button type="button" className="btn btn-ghost" onClick={onDone}>Abbrechen</button>
      </div>
    </form>
  );
}
