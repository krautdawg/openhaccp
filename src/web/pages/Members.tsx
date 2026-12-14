import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowRight, ChevronDown, Coins, Download, Landmark, Mail, Plus, Search, Shapes, Wallet, X } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { displayName, type MemberDetail, type MemberListItem } from '../../shared/members.ts';
import { CustomInputs, readCustom, useCustomFields } from '../components/CustomFields.tsx';
import { activeFacets, ColumnPicker, type ColumnKey, facetQuery, FilterChips, MembersNav, sharedText, useCloseMenus, useColumns, useCurrentView, ViewPicker, VIEWS } from '../components/MemberFilters.tsx';
import { euro, PAYMENT_METHOD_LABEL } from '../../shared/fees.ts';
import { Field } from '../components/Field.tsx';
import { GroupBadge } from '../components/GroupBadge.tsx';
import { MemberSheet } from '../components/MemberSheet.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { closeMenu, MandateLetters, MandateMenu, type MandateLetterKind } from '../components/MandateLetters.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { api, ApiError } from '../lib/api.ts';
import { todayLocal, useGroups } from '../lib/hooks.ts';
import { useTitle } from '../lib/useTitle.ts';

type List = { items: MemberListItem[]; total: number; nextCursor: string | null; openTotalCents?: number };

/** "Zahlung": the payment method, or the gap that blocks it (direct debit without a mandate). */
const NUMERIC = new Set<ColumnKey>(['nr', 'open', 'join', 'exit', 'birth', 'postal']);

/** One list cell; null shows a dash (empty, or left out by the server for this user). */
function cell(r: MemberListItem, k: ColumnKey): ReactNode {
  if (k.startsWith('custom:')) return r.custom?.[k.slice(7)] || null;
  switch (k) {
    case 'nr': return r.membershipNumber;
    case 'groups': return <span className="groups">{r.groups.map((g) => <GroupBadge key={g.id} name={g.name} color={g.color} />)}</span>;
    case 'status': return <StatusBadge status={r.status} />;
    case 'fee': return r.feePlan;
    case 'payment': return payment(r);
    case 'iban': return r.ibanMasked;
    case 'open': return r.openCents ? euro(r.openCents) : null;
    case 'join': return r.joinDate && formatDate(r.joinDate);
    case 'exit': return r.exitDate && formatDate(r.exitDate);
    case 'email': return r.email;
    case 'phone': return r.phone;
    case 'birth': return r.birthDate && formatDate(r.birthDate);
    case 'street': return r.street;
    case 'postal': return r.postalCode;
    case 'city': return r.city;
    case 'country': return r.country;
    default: return null;
  }
}

function payment(r: MemberListItem) {
  if (!r.paymentMethod) return null;
  if (r.paymentMethod === 'direct_debit' && r.mandate === 'none') return <span className="pay-gap">Mandat fehlt</span>;
  return PAYMENT_METHOD_LABEL[r.paymentMethod];
}

export function Members({ me }: { me: Me }) {
  useTitle('Mitglieder');
  const canWrite = me.permissions.members === 'write';
  const canFees = me.permissions.fees === 'write';
  // The treasurer may read members only, yet assigns fees and payment methods to many at once.
  const canSelect = canWrite || canFees;
  const navigate = useNavigate();
  const { id: openId } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const view = params.get('ansicht') ?? 'current';
  const groupId = params.get('gruppe') ?? '';
  const [search, setSearch] = useState(q);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Names for the mass-edit head when the selection came from "all matches" (most are not loaded).
  const [allSample, setAllSample] = useState<string[]>();
  // Outlives the bulk bar, which disappears with the cleared selection.
  const [bulkResult, setBulkResult] = useState<{ text: string; undo?: () => Promise<void> }>();
  const [editing, setEditing] = useState<BulkAction>();
  const [mandate, setMandate] = useState<MandateLetterKind>();
  const [creating, setCreating] = useState(params.get('neu') === '1');
  const facets = activeFacets(params);
  const searchRef = useRef<HTMLInputElement>(null);
  const columns = useColumns(me);
  const current = useCurrentView(params);
  useCloseMenus();

  // Debounced search into the URL, so views are shareable and survive reloads.
  useEffect(() => {
    const t = setTimeout(() => {
      if (search === q) return;
      const next = new URLSearchParams(params);
      if (search) next.set('q', search);
      else next.delete('q');
      setParams(next, { replace: true });
    }, 200);
    return () => clearTimeout(t);
  }, [search, q, params, setParams]);

  // "/" focuses search, "n" opens the create sheet, Esc clears the selection.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, dialog');
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'n' && canWrite) { e.preventDefault(); setCreating(true); }
      if (e.key === 'Escape') setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canWrite]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    const v = VIEWS.find((x) => x.key === view) ?? VIEWS[0]!;
    if (v.status) p.set('status', v.status);
    if (groupId) p.set('groupId', groupId);
    facetQuery(params, p);
    return p.toString();
  }, [q, view, groupId, params]);

  const list = useInfiniteQuery({
    queryKey: ['members', query],
    queryFn: ({ pageParam }) => api<List>(`/members?${query}&limit=50${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const openTotal = list.data?.pages[0]?.openTotalCents;

  const apply = (next: URLSearchParams) => {
    setSearch(next.get('q') ?? '');
    setParams(next, { replace: true });
    setSelected(new Set());
    setAllSample(undefined);
  };

  const open = (id: string) => navigate({ pathname: `/mitglieder/${id}`, search: params.toString() });
  const close = () => navigate({ pathname: '/mitglieder', search: params.toString() });

  function rowKeys(e: KeyboardEvent<HTMLTableRowElement>, id: string) {
    const row = e.currentTarget;
    if (e.key === 'Enter') open(id);
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); (row.nextElementSibling as HTMLElement | null)?.focus(); }
    if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); (row.previousElementSibling as HTMLElement | null)?.focus(); }
    if (e.key === ' ' && canSelect) { e.preventDefault(); toggle(id); }
  }

  async function selectAll() {
    const r = await api<{ ids: string[]; sample: string[] }>(`/members/ids?${query}`);
    setSelected(new Set(r.ids));
    setAllSample(r.sample);
  }

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const colCount = 1 + (canSelect ? 1 : 0) + columns.ordered.length;

  return (
    <div className="page">
      <PageHead
        title="Mitglieder"
        intro={list.data ? `${total} ${total === 1 ? 'Eintrag' : 'Einträge'} in dieser Ansicht.` : ' '}
        actions={
          <>
            <details className="menu">
              <summary className="btn io-menu"><Download size={16} aria-hidden /><span className="lbl">Importieren, exportieren</span><ChevronDown size={16} aria-hidden /></summary>
              <div className="menu-list menu-right">
                <a href={`/api/v1/members/export.csv?${query}${query ? '&' : ''}columns=${encodeURIComponent(columns.ordered.join(','))}`} download>Tabelle (CSV), diese Spalten</a>
                <a href={`/api/v1/members/export.csv?${query}`} download>Tabelle (CSV), alle Spalten</a>
                <a href={`/api/v1/members/export.pdf?${query}`} download>Liste zum Drucken (PDF)</a>
                <a href={`/api/v1/members/export.vcf?${query}`} download>Kontakte (vCard)</a>
                {(me.permissions.imports ?? 'none') === 'write' && <Link to="/einstellungen/import">Mitglieder importieren</Link>}
              </div>
            </details>
            {canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)} aria-keyshortcuts="n"><Plus size={16} aria-hidden /> Mitglied anlegen</button>}
          </>
        }
      />
      <MembersNav />

      <div className="toolbar" role="search">
        <div className="search">
          <Search size={16} aria-hidden />
          <input ref={searchRef} className="input" type="search" aria-label="Mitglieder suchen" placeholder="Name, Nummer, Ort, E-Mail" value={search} onChange={(e) => setSearch(e.target.value)} />
          {!search && <kbd aria-hidden>/</kbd>}
        </div>
        <ViewPicker me={me} params={params} onApply={apply} />
        <ColumnPicker columns={columns} />
      </div>
      <FilterChips me={me} params={params} onApply={apply} aside={current && <>Gespeichert, {sharedText(current)}</>} />

      {selected.size > 0 && !mandate && (
        <div className="bulkbar" role="toolbar" aria-label="Auswahl">
          <strong>{selected.size} ausgewählt</strong>
          {selected.size < total && <button type="button" className="linklike" onClick={() => void selectAll()}>Alle {total}<span className="lbl-long"> auswählen</span></button>}
          <span className="bulk-actions">
            {me.permissions.communication === 'write' && <button className="btn" onClick={() => navigate('/kommunikation', { state: { memberIds: [...selected] } })}><Mail size={16} aria-hidden /><span className="lbl">E-Mail schreiben</span></button>}
            {canFees && <button className="btn" onClick={() => setEditing('set_payment_method')}><Wallet size={16} aria-hidden /><span className="lbl">Zahlweise ändern</span></button>}
            {canFees && <button className="btn" onClick={() => setEditing('assign_fee')}><Coins size={16} aria-hidden /><span className="lbl">Beitrag</span></button>}
            {canWrite && <button className="btn" onClick={() => setEditing('add_to_group')}><Shapes size={16} aria-hidden /><span className="lbl">Gruppe</span></button>}
            {me.permissions.sepa === 'write' && (
              <MandateMenu end icon={<Landmark size={16} aria-hidden />}>
                <button type="button" onClick={(e) => { closeMenu(e); setMandate('request'); }}>SEPA-Mandat anfordern …</button>
                <button type="button" onClick={(e) => { closeMenu(e); setMandate('notice'); }}>SEPA-Mandat mitteilen …</button>
              </MandateMenu>
            )}
          </span>
          <kbd className="hide-sm" aria-hidden>Esc</kbd>
          <button type="button" className="icon-btn" aria-label="Auswahl aufheben" onClick={() => { setSelected(new Set()); setAllSample(undefined); setMandate(undefined); }}><X size={18} aria-hidden /></button>
        </div>
      )}
      {mandate && selected.size > 0 && (
        <div className="bulkbar" role="region" aria-label={mandate === 'request' ? 'SEPA-Mandat anfordern' : 'SEPA-Mandat mitteilen'}>
          <MandateLetters
            kind={mandate}
            memberIds={[...selected]}
            prompt={`${selected.size === 1 ? 'Einem Mitglied' : `${selected.size} Mitgliedern`} ${mandate === 'request' ? 'das Mandatsformular schicken' : 'die Daten ihres Mandats mitteilen'}:`}
            canMail={me.permissions.communication === 'write'}
            onClose={() => setMandate(undefined)}
          />
        </div>
      )}
      {bulkResult && (
        <div className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-3)' }}>
          {bulkResult.text}
          {bulkResult.undo && <> <button type="button" className="linklike" onClick={() => void bulkResult.undo!().then(() => setBulkResult({ text: 'Zurückgenommen.' }), (err: unknown) => setBulkResult({ text: err instanceof Error ? err.message : 'Das hat nicht geklappt.', undo: bulkResult.undo })).finally(() => void list.refetch())}>Rückgängig</button></>}
        </div>
      )}

      {list.isError && <div className="alert alert-error" role="alert">{(list.error as Error).message}</div>}
      {list.data && rows.length === 0 ? (
        <div className="table-wrap">
          <div className="empty-state">
            {q || groupId || view !== 'current' || facets > 0 ? (
              <>
                <h3>Niemand gefunden.</h3>
                <p>Keine Treffer für diese Suche oder diesen Filter. Ehemalige Mitglieder findest Du in der Ansicht „Ehemalige“.</p>
                <button className="btn" onClick={() => apply(new URLSearchParams())}>Filter zurücksetzen</button>
              </>
            ) : (
              <>
                <h3>Noch keine Mitglieder.</h3>
                <p>Lege das erste Mitglied an. Später kannst Du Deine bisherige Liste auch importieren.</p>
                {canWrite && <button className="btn btn-primary" onClick={() => setCreating(true)}>Mitglied anlegen</button>}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table members-table" aria-label="Mitglieder" aria-rowcount={total}>
            <thead>
              <tr>
                {canSelect && <th className="cb"><input type="checkbox" aria-label="Alle sichtbaren auswählen" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))} /></th>}
                <th scope="col">Name</th>
                {columns.ordered.map((k) => <th key={k} scope="col" className={NUMERIC.has(k) ? 'hide-sm num' : 'hide-sm'}>{columns.label(k)}</th>)}
              </tr>
            </thead>
            <tbody>
              {!list.data && Array.from({ length: 6 }, (_, i) => <tr key={i}><td colSpan={colCount}><div className="skeleton" style={{ width: `${40 + (i % 3) * 15}%` }} /></td></tr>)}
              {rows.map((r) => (
                <tr key={r.id} data-href tabIndex={0} aria-selected={selected.has(r.id)} onClick={(e) => !(e.target as HTMLElement).closest('input') && open(r.id)} onKeyDown={(e) => rowKeys(e, r.id)}>
                  {canSelect && <td className="cb"><input type="checkbox" aria-label={`${displayName(r)} auswählen`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>}
                  <td>
                    <span className="name">{displayName(r)}</span>
                    {/* Phones: two lines, name and amount, then groups, payment and status. */}
                    <span className="m-line show-sm-block" aria-hidden>
                      {r.groups.map((g) => <GroupBadge key={g.id} name={g.name} color={g.color} />)}
                      {r.paymentMethod === 'direct_debit' && r.mandate === 'none' ? payment(r) : <StatusBadge status={r.status} />}
                    </span>
                  </td>
                  {columns.ordered.map((k) => <td key={k} className={k === 'open' ? 'num m-amount' : NUMERIC.has(k) ? 'hide-sm num' : 'hide-sm'}>{cell(r, k) ?? <span className="muted">–</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && rows.length > 0 && (
        <div className="table-foot">
          <span>
            {rows.length < total ? `${rows.length} von ${total} angezeigt` : `${total} ${total === 1 ? 'Mitglied' : 'Mitglieder'}`}
            {openTotal !== undefined && `, offen zusammen ${euro(openTotal)}`}
          </span>
          {list.hasNextPage && <button className="btn" onClick={() => void list.fetchNextPage()} aria-busy={list.isFetchingNextPage}>Weitere laden</button>}
        </div>
      )}

      <MemberSheet id={openId ?? null} onClose={close} canWrite={canWrite} permissions={me.permissions} />
      {editing && (
        <MassEdit
          ids={[...selected]}
          sample={allSample ?? rows.filter((r) => selected.has(r.id)).slice(0, 3).map(displayName)}
          initial={editing}
          canFees={canFees}
          canMembers={canWrite}
          onClose={() => setEditing(undefined)}
          onDone={(result) => { setEditing(undefined); setSelected(new Set()); setAllSample(undefined); setBulkResult(result); void list.refetch(); }}
        />
      )}
      {creating && <CreateMember onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); open(id); }} />}
    </div>
  );
}

type BulkAction = 'set_payment_method' | 'add_to_group' | 'end_group' | 'assign_fee';
type Change = { id: string; name: string; number: string; before: string; after: string; from: string | null };
type BulkOutcome = { succeeded: number; skipped: { id: string; reason: string }[]; changes: Change[] };

/**
 * Mass edit (R13, P4b): what to change and the new value, then "Das ändert sich" per member from a dry run of
 * the same server code, each line deselectable. A payment-method change can be undone right after.
 */
function MassEdit({ ids, sample, initial, canFees, canMembers, onClose, onDone }: { ids: string[]; sample: string[]; initial: BulkAction; canFees: boolean; canMembers: boolean; onClose: () => void; onDone: (r: { text: string; undo?: () => Promise<void> }) => void }) {
  const { data: groups } = useGroups();
  const qc = useQueryClient();
  const [action, setAction] = useState<BulkAction>(initial);
  const [method, setMethod] = useState<string>('transfer');
  const [groupId, setGroupId] = useState('');
  const plans = useQuery({ queryKey: ['fee-plans', false], queryFn: () => api<{ id: string; name: string; status: string }[]>('/fee-plans'), enabled: canFees });
  const activePlans = plans.data?.filter((p) => p.status === 'active') ?? [];
  const [planId, setPlanId] = useState('');
  const [isMain, setIsMain] = useState(true);
  const plan = planId || activePlans[0]?.id || '';
  const [date, setDate] = useState(todayLocal());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const group = groupId || groups?.[0]?.id || '';
  const body = action === 'set_payment_method' ? { action, paymentMethod: method } : action === 'assign_fee' ? { action, feePlanId: plan, isMain, date } : { action, groupId: group, date };
  const ready = action === 'set_payment_method' || (action === 'assign_fee' ? !!plan && !!date : !!group && !!date);
  const preview = useQuery({
    queryKey: ['bulk-preview', ids, body],
    queryFn: () => api<BulkOutcome>('/members/bulk', { method: 'POST', body: { ids, ...body, dryRun: true } }),
    enabled: ready,
    placeholderData: (prev) => prev,
  });
  const changes = preview.data?.changes ?? [];
  const chosen = changes.filter((c) => !off.has(c.id));
  const more = ids.length - sample.length;

  async function run() {
    setBusy(true);
    setError(undefined);
    try {
      const r = await api<BulkOutcome | { id: string; status: string }>('/members/bulk', { method: 'POST', body: { ids: chosen.map((c) => c.id), ...body } });
      if ('status' in r) {
        // Over 100 members: a background job; the tray shows progress and the outcome.
        await qc.invalidateQueries({ queryKey: ['jobs'] });
        onDone({ text: `Läuft im Hintergrund für ${chosen.length} Mitglieder. Unten rechts siehst Du, wann es fertig ist.` });
        return;
      }
      const text = `${r.succeeded} ${r.succeeded === 1 ? 'Mitglied' : 'Mitglieder'} geändert${r.skipped.length ? `, ${r.skipped.length} übersprungen (${[...new Set(r.skipped.map((s) => s.reason))].join(' ')})` : ''}.`;
      // Undo: the same action with each member's previous value, one call per previous value.
      // A fee assignment is undone by deleting the new assignments (`from` holds their ids), possible until billed.
      let pending = r.changes;
      const undo = r.changes.length === 0
        ? undefined
        : action === 'set_payment_method'
          ? async () => {
            const byFrom = Map.groupBy(r.changes, (c) => c.from!);
            for (const [from, cs] of byFrom) await api('/members/bulk', { method: 'POST', body: { ids: cs.map((c) => c.id), action, paymentMethod: from } });
          }
          : action === 'assign_fee'
            ? async () => {
              // Each assignment on its own, so one billed meanwhile keeps none of the others; a repeated click retries
              // only the ones not confirmed deleted. A 404 is no confirmation: the member may have left the actor's scope.
              const failed: Change[] = [];
              for (const c of pending) {
                try {
                  await api(`/fee-assignments/${c.from}`, { method: 'DELETE', body: {} });
                } catch {
                  failed.push(c);
                }
              }
              pending = failed;
              if (failed.length) throw new Error(`Nicht zurückgenommen: ${failed.map((c) => c.name).join(', ')}. Schon abgerechnet oder nicht mehr in Deinem Bereich; prüfe die Beiträge im Mitglied.`);
            }
            : undefined;
      onDone({ text, undo });
    } catch (err) {
      setError(err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  }

  const title = `${ids.length} ${ids.length === 1 ? 'Mitglied' : 'Mitglieder'} ändern`;
  return (
    <Sheet
      title={title}
      open
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
          <button type="button" className="btn btn-primary" disabled={busy || chosen.length === 0 || preview.isFetching} aria-busy={busy} onClick={() => void run()}>
            {chosen.length} {chosen.length === 1 ? 'Mitglied' : 'Mitglieder'} ändern
          </button>
        </>
      }
    >
      <p className="sheet-lede">{sample.join(' · ')}{more > 0 ? ` und ${more} weitere` : ''}</p>
      <div className="form">
        <div className="field">
          <label htmlFor="me-what">Was ändern?</label>
          <select id="me-what" className="select" style={{ width: '100%' }} value={action} onChange={(e) => { setAction(e.target.value as BulkAction); setOff(new Set()); }}>
            {canFees && <option value="set_payment_method">Zahlweise</option>}
            {canFees && <option value="assign_fee">Beitrag zuordnen</option>}
            {canMembers && <option value="add_to_group">Zu einer Gruppe hinzufügen</option>}
            {canMembers && <option value="end_group">Gruppe beenden</option>}
          </select>
        </div>
        {action === 'set_payment_method' ? (
          <div className="field">
            <span className="label" id="me-method">Neue Zahlweise</span>
            <div className="segmented" role="group" aria-labelledby="me-method">
              {(['direct_debit', 'transfer', 'cash'] as const).map((k) => <button type="button" key={k} aria-pressed={method === k} onClick={() => { setMethod(k); setOff(new Set()); }}>{PAYMENT_METHOD_LABEL[k]}</button>)}
            </div>
            <p className="meta">Gilt ab der nächsten Rechnung. Bereits ausgestellte Rechnungen bleiben, wie sie sind.</p>
          </div>
        ) : action === 'assign_fee' ? (
          <>
            <div className="form-row">
              <div className="field">
                <label htmlFor="me-plan">Beitrag</label>
                <select id="me-plan" className="select" style={{ width: '100%' }} value={plan} onChange={(e) => { setPlanId(e.target.value); setOff(new Set()); }}>
                  {activePlans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="field"><label htmlFor="me-date">ab</label><input id="me-date" type="date" className="input" value={date} required onChange={(e) => setDate(e.target.value)} /></div>
            </div>
            <label className="check"><input type="checkbox" checked={isMain} onChange={(e) => { setIsMain(e.target.checked); setOff(new Set()); }} /> Hauptbeitrag (sonst zusätzlicher Beitrag)</label>
            {plans.data && activePlans.length === 0 && <p className="meta">Lege zuerst unter Beiträge einen Beitrag an.</p>}
          </>
        ) : (
          <div className="form-row">
            <div className="field">
              <label htmlFor="me-group">Gruppe</label>
              <select id="me-group" className="select" style={{ width: '100%' }} value={group} onChange={(e) => { setGroupId(e.target.value); setOff(new Set()); }}>
                {groups?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="me-date">{action === 'add_to_group' ? 'ab' : 'zum'}</label><input id="me-date" type="date" className="input" value={date} required onChange={(e) => setDate(e.target.value)} /></div>
          </div>
        )}
      </div>

      <section className="sheet-section" aria-labelledby="me-effects" aria-busy={preview.isFetching}>
        <h3 id="me-effects">Das ändert sich</h3>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {preview.isError && <div className="alert alert-error" role="alert">{(preview.error as Error).message}</div>}
        {preview.data && changes.length === 0 && <p className="muted">Für diese Auswahl ändert sich nichts.</p>}
        {changes.length > 0 && (
          <ul className="effects">
            {changes.map((c) => (
              <li key={c.id}>
                <input type="checkbox" aria-label={`${c.name} ändern`} checked={!off.has(c.id)} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                <span className="obj">{c.name} <span className="meta num">Nr. {c.number}</span></span>
                <span className="delta"><del>{c.before}</del><ArrowRight size={14} aria-label="wird zu" /><ins>{c.after}</ins></span>
              </li>
            ))}
          </ul>
        )}
        {preview.data && preview.data.skipped.length > 0 && (
          <p className="meta" style={{ marginTop: 'var(--s-3)' }}>
            {preview.data.skipped.length} bleiben, wie sie sind: {[...new Set(preview.data.skipped.map((s) => s.reason))].join(' ')}
          </p>
        )}
        <p className="note">Jede Änderung steht im Verlauf des Mitglieds.{action === 'set_payment_method' || action === 'assign_fee' ? ` Direkt nach dem Speichern kannst Du sie mit „Rückgängig“ zurücknehmen${ids.length > 100 ? ', außer bei über 100 Mitgliedern (Hintergrundaufgabe)' : ''}.` : ''}</p>
      </section>
    </Sheet>
  );
}

function CreateMember({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const { data: groups } = useGroups();
  const [kind, setKind] = useState<'natural' | 'organisation'>('natural');
  const { data: customFields } = useCustomFields();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = { kind, groupIds: f.getAll('groupIds') };
    for (const k of ['firstName', 'lastName', 'companyName', 'email', 'street', 'postalCode', 'city', 'joinDate', 'birthDate']) {
      const v = f.get(k);
      if (typeof v === 'string' && v) body[k] = v;
    }
    if (f.get('applicant') === 'on') delete body.joinDate;
    if (customFields?.length) body.custom = readCustom(f, customFields.filter((x) => x.required));
    setBusy(true);
    setError(undefined);
    try {
      const m = await api<MemberDetail>('/members', { method: 'POST', body });
      await qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
      onCreated(m.id);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Mitglied anlegen" open onClose={onClose}>
      <form id="create-member" className="form" onSubmit={submit} noValidate>
        {error && !error.problem.errors && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
        <div className="segmented" role="group" aria-label="Art">
          <button type="button" aria-pressed={kind === 'natural'} onClick={() => setKind('natural')}>Person</button>
          <button type="button" aria-pressed={kind === 'organisation'} onClick={() => setKind('organisation')}>Firma oder Verein</button>
        </div>
        {kind === 'natural' ? (
          <div className="form-row">
            <Field label="Vorname" name="firstName" autoComplete="off" autoFocus />
            <Field label="Nachname" name="lastName" autoComplete="off" required error={error?.fieldError('lastName')} />
          </div>
        ) : (
          <Field label="Name der Firma oder des Vereins" name="companyName" required error={error?.fieldError('companyName')} />
        )}
        <Field label="E-Mail" name="email" type="email" error={error?.fieldError('email')} />
        <Field label="Straße und Hausnummer" name="street" />
        <div className="form-row">
          <Field label="PLZ" name="postalCode" inputMode="numeric" error={error?.fieldError('postalCode')} />
          <Field label="Ort" name="city" />
        </div>
        <div className="form-row">
          <Field label="Eintritt" name="joinDate" type="date" defaultValue={todayLocal()} error={error?.fieldError('joinDate')} />
          {kind === 'natural' && <Field label="Geburtsdatum" name="birthDate" type="date" error={error?.fieldError('birthDate')} />}
        </div>
        {customFields && <CustomInputs fields={customFields} only="required" error={error} />}
        <label className="check"><input type="checkbox" name="applicant" /> Erst als Antrag erfassen (noch nicht aufgenommen)</label>
        {groups && groups.length > 0 && (
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label" style={{ marginBottom: 'var(--s-1)' }}>Gruppen</legend>
            {groups.map((g) => <label key={g.id} className="check"><input type="checkbox" name="groupIds" value={g.id} /> {g.name}</label>)}
          </fieldset>
        )}
        <div className="actions-row">
          <button className="btn btn-primary" aria-busy={busy} disabled={busy}>Anlegen</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
        </div>
      </form>
    </Sheet>
  );
}
