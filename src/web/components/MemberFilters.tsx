import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NavLink, useLocation } from 'react-router';
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, Columns3, Plus, Trash2, X } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { formatDate } from '../../shared/dates.ts';
import { PAYMENT_METHOD_LABEL } from '../../shared/fees.ts';
import { api, ApiError } from '../lib/api.ts';
import { useGroups } from '../lib/hooks.ts';
import { useCustomFields } from './CustomFields.tsx';

/** URL parameter (German, shareable) → API query parameter. */
export const FILTERS = {
  zahlweise: 'paymentMethod',
  alter_von: 'ageFrom',
  alter_bis: 'ageTo',
  eintritt_von: 'joinFrom',
  eintritt_bis: 'joinTo',
  austritt_von: 'exitFrom',
  austritt_bis: 'exitTo',
  mandat: 'mandate',
  beitrag: 'fee',
  haushalt: 'household',
  email: 'email',
  offen: 'openBalance',
  feld: 'cf',
} as const;
export type FilterKey = keyof typeof FILTERS;

/** Built-in views: the member status, and one fixed filter set (`params`). */
export const MANDATE_MISSING = 'zahlweise=direct_debit&mandat=none';
export const VIEWS: readonly { key: string; label: string; status: string; params?: string }[] = [
  { key: 'current', label: 'Aktuell', status: '' },
  { key: 'active', label: 'Aktiv', status: 'active' },
  { key: 'applicant', label: 'Anträge', status: 'applicant' },
  { key: 'resigned', label: 'Gekündigt', status: 'resigned' },
  { key: 'former', label: 'Ehemalige', status: 'former' },
  { key: 'mandate', label: 'Mandat unvollständig', status: '', params: MANDATE_MISSING },
];

/** API query for the facet parameters in the URL; exit filters include former members. */
export function facetQuery(params: URLSearchParams, into: URLSearchParams) {
  for (const [ui, apiKey] of Object.entries(FILTERS)) {
    const v = params.get(ui);
    if (v) into.set(apiKey, v);
  }
  if (params.get('austritt_von') || params.get('austritt_bis')) into.set('includeFormer', 'true');
}
export const activeFacets = (params: URLSearchParams) => Object.keys(FILTERS).filter((k) => params.get(k)).length;

interface View { id: string; name: string; params: string; shared: boolean; sharedRoleName: string | null; mine: boolean }
export const useViews = () => useQuery({ queryKey: ['member-views'], queryFn: () => api<View[]>('/member-views') });

/** List parameters that make up a view (search text and the create flag are not part of it). */
const viewKey = (p: URLSearchParams) => [...p].filter(([k, v]) => v && k !== 'neu').sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('&');
export const sharedText = (v: View) => (v.sharedRoleName ? `geteilt mit Rolle ${v.sharedRoleName}` : v.shared ? 'geteilt' : 'nur für Dich');
/** The saved view the URL shows right now, if any. */
export function useCurrentView(params: URLSearchParams) {
  const { data } = useViews();
  const key = viewKey(params);
  return data?.find((v) => viewKey(new URLSearchParams(v.params)) === key);
}

const errorText = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');
const closeMenu = (el: HTMLElement) => el.closest('details')?.removeAttribute('open');

/** Open menus (details.menu) close on a click outside them and on Escape. */
export function useCloseMenus() {
  useEffect(() => {
    const close = (keep?: EventTarget | null) => document.querySelectorAll<HTMLDetailsElement>('details.menu[open]').forEach((d) => !d.contains(keep as Node) && d.removeAttribute('open'));
    const onDown = (e: PointerEvent) => close(e.target);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, []);
}

/** Tabs of the member area: the list and its sub-pages. */
export function MembersNav() {
  const { pathname } = useLocation();
  const reports = ['/mitglieder/bestandserhebung', '/mitglieder/ehrungen', '/mitglieder/arbeitsstunden'].includes(pathname);
  return (
    <nav className="subnav" aria-label="Mitglieder">
      <NavLink to="/mitglieder" end>Liste</NavLink>
      <NavLink to="/mitglieder/haushalte">Haushalte</NavLink>
      <NavLink to="/mitglieder/dubletten">Dubletten</NavLink>
      <NavLink to="/mitglieder/profile">Profile</NavLink>
      <NavLink to="/mitglieder/bestandserhebung" aria-current={reports ? 'page' : undefined}>Auswertungen</NavLink>
    </nav>
  );
}

/** One picker for the built-in status views and the saved views; saving and deleting live here too. */
export function ViewPicker({ me, params, onApply }: { me: Me; params: URLSearchParams; onApply: (params: URLSearchParams) => void }) {
  const qc = useQueryClient();
  const views = useViews();
  const current = useCurrentView(params);
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<{ id: string; name: string }[]>('/roles'), enabled: me.permissions.settings === 'write' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const builtIn = VIEWS.find((v) => (v.params ? viewKey(new URLSearchParams(v.params)) === viewKey(params) : v.key === (params.get('ansicht') ?? 'current'))) ?? VIEWS[0]!;
  const label = current?.name ?? builtIn.label;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const next = new URLSearchParams(params);
    next.delete('neu');
    setError(undefined);
    try {
      await api('/member-views', { method: 'POST', body: { name: String(f.get('name')).trim(), params: next.toString(), sharedRoleId: (f.get('share') as string) || null } });
      await qc.invalidateQueries({ queryKey: ['member-views'] });
      setSaving(false);
    } catch (err) {
      setError(errorText(err));
    }
  }
  async function remove(id: string) {
    setError(undefined);
    try {
      await api(`/member-views/${id}`, { method: 'DELETE' });
    } catch (err) {
      setError(errorText(err));
    }
    await qc.invalidateQueries({ queryKey: ['member-views'] });
  }

  return (
    <details className="menu viewpick" onToggle={(e) => !(e.currentTarget as HTMLDetailsElement).open && setSaving(false)}>
      <summary className="btn"><Bookmark size={16} aria-hidden /><span className="muted hide-sm">Ansicht</span> <strong>{label}</strong><ChevronDown size={16} aria-hidden /></summary>
      <div className="menu-list viewpick-list">
        <ul aria-label="Ansichten">
          {VIEWS.map((v) => (
            <li key={v.key}>
              <button type="button" aria-current={!current && v === builtIn ? 'true' : undefined} onClick={(e) => { closeMenu(e.currentTarget); onApply(new URLSearchParams(v.params ?? (v.status ? { ansicht: v.key } : {}))); }}>{v.label}</button>
            </li>
          ))}
        </ul>
        {views.data && views.data.length > 0 && (
          <ul aria-label="Gespeicherte Ansichten">
            {views.data.map((v) => (
              <li key={v.id}>
                <button type="button" aria-current={current?.id === v.id ? 'true' : undefined} onClick={(e) => { closeMenu(e.currentTarget); onApply(new URLSearchParams(v.params)); }}>
                  {v.name}<span className="meta"><span className="sr-only">, </span>{sharedText(v)}</span>
                </button>
                {(v.mine || me.permissions.settings === 'write') && <button type="button" className="icon-btn" aria-label={`Ansicht ${v.name} löschen`} onClick={() => void remove(v.id)}><Trash2 size={16} aria-hidden /></button>}
              </li>
            ))}
          </ul>
        )}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {saving ? (
          <form className="viewpick-save" onSubmit={save}>
            <div className="field"><label htmlFor="view-name">Name der Ansicht</label><input id="view-name" name="name" className="input" required maxLength={80} autoFocus placeholder="z. B. Lastschrift ohne Mandat" /></div>
            {me.permissions.settings === 'write' && roles.data && (
              <div className="field"><label htmlFor="view-share">Teilen mit</label><select id="view-share" name="share" className="select" style={{ width: '100%' }} defaultValue=""><option value="">nur mir</option>{roles.data.map((r) => <option key={r.id} value={r.id}>Rolle {r.name}</option>)}</select></div>
            )}
            <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary">Speichern</button><button type="button" className="btn btn-ghost" onClick={() => setSaving(false)}>Abbrechen</button></div>
          </form>
        ) : (
          !current && <button type="button" className="viewpick-add" onClick={() => setSaving(true)}><Plus size={16} aria-hidden /> Aktuelle Filter als Ansicht speichern</button>
        )}
      </div>
    </details>
  );
}

type Kind = 'options' | 'number' | 'date' | 'flag' | 'custom';
interface Facet { id: string; label: string; keys: [string, ...string[]]; kind: Kind; options?: [string, string][]; may?: boolean }

/** Active filters as chips that open their editor in place; "+ Filter" adds one. */
export function FilterChips({ me, params, onApply, aside }: { me: Me; params: URLSearchParams; onApply: (next: URLSearchParams) => void; aside?: ReactNode }) {
  const { data: groups } = useGroups();
  const { data: fields } = useCustomFields();
  const liveFields = fields?.filter((f) => !f.archived) ?? [];
  // Beitragspflicht offers the two states plus every fee plan by name, so "who pays plan X" is one chip.
  const mayFees = (me.permissions.fees ?? 'none') !== 'none';
  const { data: feePlans } = useQuery({ queryKey: ['fee-plans'], queryFn: () => api<{ id: string; name: string }[]>('/fee-plans'), enabled: mayFees });
  // Facets only for data the user may see (the API refuses the others).
  const facets: Facet[] = [
    { id: 'status', label: 'Status', keys: ['ansicht'], kind: 'options', options: VIEWS.filter((v) => v.status).map((v) => [v.key, v.label]) },
    { id: 'gruppe', label: 'Gruppe', keys: ['gruppe'], kind: 'options', options: groups?.map((g) => [g.id, g.name]) ?? [] },
    { id: 'zahlweise', label: 'Zahlweise', keys: ['zahlweise'], kind: 'options', options: (['direct_debit', 'transfer', 'cash', 'none'] as const).map((k) => [k, PAYMENT_METHOD_LABEL[k]]), may: (me.permissions.fees ?? 'none') !== 'none' },
    { id: 'mandat', label: 'SEPA-Mandat', keys: ['mandat'], kind: 'options', options: [['active', 'aktiv'], ['none', 'keins']], may: (me.permissions.sepa ?? 'none') !== 'none' },
    { id: 'beitrag', label: 'Beitragspflicht', keys: ['beitrag'], kind: 'options', options: [['active', 'beitragspflichtig'], ['none', 'beitragsfrei'], ...(feePlans ?? []).map((p): [string, string] => [p.id, `Beitrag: ${p.name}`])], may: mayFees },
    { id: 'alter', label: 'Alter', keys: ['alter_von', 'alter_bis'], kind: 'number', may: !me.restricted.includes('birth_date') },
    { id: 'eintritt', label: 'Eintritt', keys: ['eintritt_von', 'eintritt_bis'], kind: 'date' },
    { id: 'austritt', label: 'Austritt', keys: ['austritt_von', 'austritt_bis'], kind: 'date' },
    { id: 'email', label: 'E-Mail-Adresse', keys: ['email'], kind: 'options', options: [['present', 'vorhanden'], ['missing', 'fehlt'], ...((me.permissions.communication ?? 'none') !== 'none' ? [['undeliverable', 'unzustellbar (Bounce oder gesperrt)']] : [])], may: !me.restricted.includes('email') },
    { id: 'haushalt', label: 'Haushalt', keys: ['haushalt'], kind: 'options', options: [['yes', 'im Haushalt'], ['no', 'einzeln']] },
    { id: 'offen', label: 'Offene Posten', keys: ['offen'], kind: 'flag', may: (me.permissions.invoices ?? 'none') !== 'none' },
    { id: 'feld', label: 'Eigenes Feld', keys: ['feld'], kind: 'custom', may: liveFields.length > 0 },
  ].filter((f) => f.may !== false) as Facet[];
  const [adding, setAdding] = useState<string>();
  const isSet = (f: Facet) => f.keys.some((k) => params.get(k));
  const active = facets.filter((f) => isSet(f) || f.id === adding);

  const set = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(values)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setAdding(undefined);
    onApply(next);
  };
  const clear = (f: Facet) => set(Object.fromEntries(f.keys.map((k) => [k, ''])));

  function valueText(f: Facet) {
    const [a = '', b = ''] = f.keys.map((k) => params.get(k) ?? '');
    if (f.kind === 'options') return f.options?.find(([k]) => k === a)?.[1] ?? (a ? '…' : 'wählen');
    if (f.kind === 'flag') return 'ja';
    if (f.kind === 'custom') {
      const field = liveFields.find((x) => x.id === a.slice(0, 36));
      return a ? `${field?.label ?? 'Feld'} = ${a.slice(37)}` : 'wählen';
    }
    const show = f.kind === 'date' ? formatDate : (v: string) => v;
    if (a && b) return `${show(a)} – ${show(b)}`;
    if (a) return `ab ${show(a)}`;
    if (b) return `bis ${show(b)}`;
    return 'wählen';
  }

  return (
    <div className="filters" role="group" aria-label="Aktive Filter">
      {active.map((f) => (
        <span className="fchip" key={f.id}>
          <details className="menu" open={f.id === adding || undefined} onToggle={(e) => !(e.currentTarget as HTMLDetailsElement).open && f.id === adding && setAdding(undefined)}>
            <summary aria-label={`Filter ${f.label} ändern`}>{f.label} <strong>{valueText(f)}</strong></summary>
            <div className="menu-list facet-editor">
              <FacetEditor facet={f} params={params} fields={liveFields} onSet={(values, el) => { closeMenu(el); set(values); }} />
            </div>
          </details>
          <button type="button" aria-label={`Filter ${f.label} entfernen`} onClick={() => (isSet(f) ? clear(f) : setAdding(undefined))}><X size={14} aria-hidden /></button>
        </span>
      ))}
      <details className="menu">
        <summary className="fchip fchip-add"><Plus size={14} aria-hidden /> Filter</summary>
        <div className="menu-list">
          {facets.filter((f) => !active.includes(f)).map((f) => (
            <button type="button" key={f.id} className="menu-item" onClick={(e) => { closeMenu(e.currentTarget); if (f.kind === 'flag') set({ [f.keys[0]]: 'true' }); else setAdding(f.id); }}>{f.label}</button>
          ))}
        </div>
      </details>
      {aside && <span className="filters-aside">{aside}</span>}
    </div>
  );
}

function FacetEditor({ facet: f, params, fields, onSet }: { facet: Facet; params: URLSearchParams; fields: { id: string; label: string; type: string; options: string[] }[]; onSet: (values: Record<string, string>, el: HTMLElement) => void }) {
  const [fieldId, setFieldId] = useState(params.get('feld')?.slice(0, 36) ?? fields[0]?.id ?? '');
  const field = fields.find((x) => x.id === fieldId);
  if (f.kind === 'options' || f.kind === 'flag') {
    const cur = params.get(f.keys[0]);
    const options: [string, string][] = f.kind === 'flag' ? [['true', 'ja']] : f.options ?? [];
    return (
      <ul aria-label={f.label}>
        {options.map(([k, l]) => <li key={k}><button type="button" aria-current={cur === k ? 'true' : undefined} onClick={(e) => onSet({ [f.keys[0]]: k }, e.currentTarget)}>{l}</button></li>)}
      </ul>
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const get = (k: string) => ((d.get(k) as string | null) ?? '').trim();
    if (f.kind === 'custom') return onSet({ feld: fieldId && get('v') ? `${fieldId}:${get('v')}` : '' }, e.currentTarget);
    // Ages are whole numbers; anything else is dropped instead of breaking the list.
    const ok = (v: string) => (f.kind === 'number' ? /^\d{1,3}$/.test(v) : !!v);
    onSet(Object.fromEntries(f.keys.map((k) => [k, ok(get(k)) ? get(k) : ''])), e.currentTarget);
  }
  const id = (k: string) => `fe-${k}`;
  return (
    <form className="facet-form" onSubmit={submit}>
      {f.kind === 'custom' ? (
        <>
          <div className="field"><label htmlFor="fe-field">Feld</label><select id="fe-field" className="select" style={{ width: '100%' }} value={fieldId} onChange={(e) => setFieldId(e.target.value)}>{fields.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></div>
          <div className="field">
            <label htmlFor="fe-v">Wert</label>
            {field?.type === 'select' || field?.type === 'multiselect'
              ? <select id="fe-v" name="v" className="select" style={{ width: '100%' }} defaultValue={params.get('feld')?.slice(37) ?? ''}>{field.options.map((o) => <option key={o}>{o}</option>)}</select>
              : field?.type === 'checkbox'
                ? <select id="fe-v" name="v" className="select" style={{ width: '100%' }} defaultValue={params.get('feld')?.slice(37) ?? 'true'}><option value="true">ja</option><option value="false">nein</option></select>
                : <input id="fe-v" name="v" className="input" defaultValue={params.get('feld')?.slice(37) ?? ''} />}
          </div>
        </>
      ) : (
        <div className="form-row">
          {f.keys.map((k, i) => (
            <div className="field" key={k}>
              <label htmlFor={id(k)}>{i === 0 ? 'von' : 'bis'}<span className="sr-only"> ({f.label})</span></label>
              {f.kind === 'date'
                ? <input id={id(k)} name={k} type="date" className="input" defaultValue={params.get(k) ?? ''} />
                : <input id={id(k)} name={k} className="input num" inputMode="numeric" pattern="\d*" defaultValue={params.get(k) ?? ''} />}
            </div>
          ))}
        </div>
      )}
      <button className="btn btn-primary">Anwenden</button>
    </form>
  );
}

/**
 * Optional list columns in the chosen order; the choice is kept in this browser. Own fields are `custom:<id>`. A
 * column the server leaves out for this user (restricted field, no right) stays empty; the export takes the same keys.
 */
export const COLUMNS = [
  { key: 'nr', label: 'Nr.' },
  { key: 'groups', label: 'Gruppen' },
  { key: 'status', label: 'Status' },
  { key: 'fee', label: 'Beitrag', perm: 'fees' },
  { key: 'payment', label: 'Zahlung', perm: 'fees' },
  { key: 'iban', label: 'IBAN', perm: 'sepa' },
  { key: 'open', label: 'Offen', perm: 'invoices' },
  { key: 'join', label: 'Eintritt' },
  { key: 'exit', label: 'Austritt' },
  { key: 'email', label: 'E-Mail' },
  { key: 'phone', label: 'Telefon' },
  { key: 'birth', label: 'Geburtsdatum' },
  { key: 'street', label: 'Straße' },
  { key: 'postal', label: 'PLZ' },
  { key: 'city', label: 'Ort' },
  { key: 'country', label: 'Land' },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]['key'] | `custom:${string}`;
const DEFAULT_COLUMNS: ColumnKey[] = ['nr', 'groups', 'status', 'fee', 'payment', 'open'];
const STORE = 'ov.members.columns';

/** Columns that show a restrictable field: offered only when the user may see it. */
const RESTRICTED_BY: Partial<Record<string, string>> = { email: 'email', phone: 'phone', birth: 'birth_date', iban: 'iban' };

export function useColumns(me: Me) {
  const fields = useCustomFields();
  const allowed: { key: ColumnKey; label: string }[] = [
    ...COLUMNS.filter((c) => (!('perm' in c) || (me.permissions[c.perm] ?? 'none') !== 'none') && !me.restricted.includes(RESTRICTED_BY[c.key] ?? '') && (c.key !== 'iban' || me.mfa.enrolled)),
    ...(fields.data ?? []).filter((f) => !f.archived).map((f) => ({ key: `custom:${f.id}` as const, label: f.label })),
  ];
  const [chosen, setChosen] = useState<ColumnKey[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? 'null');
      return Array.isArray(v) ? [...new Set(v as ColumnKey[])] : DEFAULT_COLUMNS;
    } catch {
      return DEFAULT_COLUMNS;
    }
  });
  const save = (next: ColumnKey[]) => {
    setChosen(next);
    localStorage.setItem(STORE, JSON.stringify(next));
  };
  /** The shown columns in their order. */
  const ordered = chosen.filter((k) => allowed.some((c) => c.key === k));
  const shown = new Set(ordered);
  const toggle = (k: ColumnKey) => save(shown.has(k) ? chosen.filter((x) => x !== k) : [...chosen, k]);
  /** Swaps a shown column with its shown neighbour. */
  const move = (k: ColumnKey, by: -1 | 1) => {
    const other = ordered[ordered.indexOf(k) + by];
    if (!other) return;
    save(chosen.map((x) => (x === k ? other : x === other ? k : x)));
  };
  const label = (k: ColumnKey) => allowed.find((c) => c.key === k)?.label ?? '';
  return { allowed, ordered, shown, toggle, move, label };
}

export function ColumnPicker({ columns }: { columns: ReturnType<typeof useColumns> }) {
  const rest = columns.allowed.filter((c) => !columns.shown.has(c.key));
  return (
    <details className="menu">
      <summary className="btn btn-ghost"><Columns3 size={16} aria-hidden /> Spalten</summary>
      <div className="menu-list column-picker" role="group" aria-label="Spalten">
        {columns.ordered.map((k, i) => (
          <div key={k} className="menu-check column-row">
            <label className="check"><input type="checkbox" checked onChange={() => columns.toggle(k)} /> {columns.label(k)}</label>
            <button type="button" className="icon-btn" aria-label={`${columns.label(k)} nach vorn`} disabled={i === 0} onClick={() => columns.move(k, -1)}><ArrowUp size={14} aria-hidden /></button>
            <button type="button" className="icon-btn" aria-label={`${columns.label(k)} nach hinten`} disabled={i === columns.ordered.length - 1} onClick={() => columns.move(k, 1)}><ArrowDown size={14} aria-hidden /></button>
          </div>
        ))}
        {rest.map((c) => <label key={c.key} className="check menu-check"><input type="checkbox" checked={false} onChange={() => columns.toggle(c.key)} /> {c.label}</label>)}
      </div>
    </details>
  );
}
