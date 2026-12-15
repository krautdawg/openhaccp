import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleCheck, Clock, Copy, FileDown, FileSpreadsheet, FileText, Link2, Printer, Table2 } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useInstanceConfig } from '../../../lib/session.tsx';
import { useTitle } from '../../../lib/useTitle.ts';
import { text, useText, useUiLang, type TextKey, type Tx } from '../../../lang/index.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import './export.css';

interface Template { id: string; name: string; category: string; archived: boolean }
interface Site { id: string; name: string; archived: boolean }
interface Unit { id: string; name: string; siteId: string; templateIds: string[] }
interface Link { id: string; label: string; from: string; to: string; templateIds: string[] | null; includeStaff: boolean; siteId: string | null; siteName: string | null; expiresAt: string; revokedAt: string | null; useCount: number; lastUsedAt: string | null; createdAt: string }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeOf(months: number) {
  const to = new Date();
  const from = new Date(to);
  from.setMonth(from.getMonth() - months);
  from.setDate(from.getDate() + 1);
  return { from: iso(from), to: iso(to) };
}
const PRESETS: { label: TextKey; months: number }[] = [
  { label: 'haccp.xp.m1', months: 1 },
  { label: 'haccp.xp.m3', months: 3 },
  { label: 'haccp.xp.m12', months: 12 },
];
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
const message = (err: unknown, lang: UiLang) => (err instanceof ApiError ? [err.problem.title, err.problem.detail ?? err.problem.errors?.[0]?.message].filter(Boolean).join(' ') : text(lang, 'haccp.common.failed'));

function save(blob: Blob, name: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const fileName = (res: Response, fallback: string) => /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback;

/** Export (lane L6): the record as PDF or CSV for a chosen range and checks, and time-limited inspector links. */
export function ExportPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.xp.title'));
  const canLink = me.permissions.exports === 'write';
  const templates = useQuery({ queryKey: ['export-templates'], queryFn: () => api<Template[]>('/exports/templates') });
  const sites = useQuery({ queryKey: ['export-sites'], queryFn: () => api<Site[]>('/exports/sites') });
  const activeSites = sites.data?.filter((x) => !x.archived) ?? [];
  const [siteId, setSiteId] = useState<string | null>(null); // null = every site
  const [paper, setPaper] = useState(false);
  const [range, setRange] = useState(() => rangeOf(3));
  const [preset, setPreset] = useState<number | null>(3);
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = all
  const [opts, setOpts] = useState({ includeStaff: true, includeAllergens: false, includeConcept: true });
  const [busy, setBusy] = useState<'pdf' | 'csv' | 'xlsx' | null>(null);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const tooLong = days(range.from, range.to) > 366;
  const reversed = range.to < range.from;
  const rangeError = reversed ? tx('haccp.xp.reversed') : tooLong ? tx('haccp.xp.tooLong') : undefined;
  const templateIds = picked ? [...picked] : undefined;
  const noneChosen = picked?.size === 0;

  async function download(kind: 'pdf' | 'csv' | 'xlsx') {
    setBusy(kind);
    setError(undefined);
    setDone(undefined);
    // A file answer, so not through api(): that one reads JSON.
    const res = await (kind === 'pdf'
      ? fetch('/api/v1/exports/inspection.pdf', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...range, templateIds, ...opts, siteId }) })
      : fetch(`/api/v1/exports/checks.${kind}?${new URLSearchParams({ ...range, ...(templateIds ? { templateIds: templateIds.join(',') } : {}), ...(siteId ? { siteId } : {}) })}`, { credentials: 'same-origin' })
    ).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const p = (await res?.json().catch(() => null)) as { title?: string; detail?: string } | null;
      return setError(p ? [p.title, p.detail].filter(Boolean).join(' ') : tx('haccp.xp.noConnection'));
    }
    save(await res.blob(), fileName(res, kind === 'pdf' ? 'Eigenkontrollen.pdf' : `Eintraege.${kind}`));
    setDone(kind === 'pdf' ? tx('haccp.xp.pdfDone', { n: res.headers.get('x-export-number') ?? '' }) : tx(kind === 'csv' ? 'haccp.xp.csvDone' : 'haccp.xp.xlsxDone'));
  }

  function toggle(id: string) {
    const all = templates.data?.map((t) => t.id) ?? [];
    const next = new Set(picked ?? all);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next.size === all.length ? null : next);
  }

  return (
    <div className="page">
      <PageHead title={tx('haccp.xp.title')} intro={tx('haccp.xp.intro')} />

      <form className="xp" noValidate onSubmit={(e) => { e.preventDefault(); void download('pdf'); }} aria-label={tx('haccp.xp.pick')}>
        <fieldset className="xp-block">
          <legend>{tx('haccp.xp.period')}</legend>
          <div className="segmented" role="group" aria-label={tx('haccp.xp.quick')}>
            {PRESETS.map((p) => (
              <button key={p.months} type="button" aria-pressed={preset === p.months} onClick={() => { setRange(rangeOf(p.months)); setPreset(p.months); }}>{tx(p.label)}</button>
            ))}
          </div>
          <div className="xp-dates">
            <Field label={tx('haccp.common.from')} type="date" value={range.from} max={range.to} onChange={(e) => { setRange({ ...range, from: e.target.value }); setPreset(null); }} />
            <Field label={tx('haccp.common.to')} type="date" value={range.to} min={range.from} onChange={(e) => { setRange({ ...range, to: e.target.value }); setPreset(null); }} error={rangeError} />
          </div>
        </fieldset>

        {activeSites.length > 1 && (
          <fieldset className="xp-block">
            <legend>{tx('haccp.common.site')}</legend>
            <div className="segmented xp-sites" role="group" aria-label={tx('haccp.xp.pickSite')}>
              <button type="button" aria-pressed={siteId === null} onClick={() => setSiteId(null)}>{tx('haccp.common.allSites')}</button>
              {activeSites.map((x) => <button key={x.id} type="button" aria-pressed={siteId === x.id} onClick={() => setSiteId(x.id)}>{x.name}</button>)}
            </div>
            <p className="hint">{tx(siteId ? 'haccp.xp.siteOnly' : 'haccp.xp.sitePerPart')}</p>
          </fieldset>
        )}

        <fieldset className="xp-block">
          <legend>{tx('haccp.xp.checks')}</legend>
          {templates.isError && <div className="alert alert-error" role="alert">{message(templates.error, lang)}</div>}
          {templates.data?.length === 0 && <p className="muted">{tx('haccp.xp.noChecks')}</p>}
          {!!templates.data?.length && (
            <ul className="check-list xp-checks">
              <li><label className="check"><input type="checkbox" checked={picked === null} onChange={() => setPicked(picked === null ? new Set() : null)} /> <strong>{tx('haccp.xp.allChecks')}</strong></label></li>
              {templates.data.map((t) => (
                <li key={t.id}><label className="check"><input type="checkbox" checked={picked === null || picked.has(t.id)} onChange={() => toggle(t.id)} /> {t.name}{t.archived && <span className="muted"> {tx('haccp.xp.archived')}</span>}</label></li>
              ))}
            </ul>
          )}
          {noneChosen && <p className="error" role="alert">{tx('haccp.xp.pickOne')}</p>}
        </fieldset>

        <fieldset className="xp-block">
          <legend>{tx('haccp.xp.inPdf')}</legend>
          <ul className="check-list">
            <li><label className="check"><input type="checkbox" checked={opts.includeStaff} onChange={(e) => setOpts({ ...opts, includeStaff: e.target.checked })} /> {tx('haccp.xp.staff')}</label></li>
            <li><label className="check"><input type="checkbox" checked={opts.includeAllergens} onChange={(e) => setOpts({ ...opts, includeAllergens: e.target.checked })} /> {tx('haccp.xp.allergens')}</label></li>
            <li><label className="check"><input type="checkbox" checked={opts.includeConcept} onChange={(e) => setOpts({ ...opts, includeConcept: e.target.checked })} /> {tx('haccp.xp.concept')}</label></li>
          </ul>
        </fieldset>

        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {done && <div className="alert alert-ok" role="status"><CircleCheck size={18} strokeWidth={2.5} aria-hidden className="xp-ico" />{done}</div>}
        <div className="xp-actions">
          <button className="btn btn-primary" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'pdf'}><FileDown size={20} strokeWidth={2.25} aria-hidden />{tx(busy === 'pdf' ? 'haccp.xp.pdfBusy' : 'haccp.xp.pdf')}</button>
          <button type="button" className="btn" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'xlsx'} onClick={() => void download('xlsx')}><Table2 size={20} strokeWidth={2.25} aria-hidden />{tx('haccp.xp.xlsx')}</button>
          <button type="button" className="btn" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'csv'} onClick={() => void download('csv')}><FileSpreadsheet size={20} strokeWidth={2.25} aria-hidden />{tx('haccp.xp.csv')}</button>
        </div>
        <p className="hint xp-hint">{tx('haccp.xp.hint')}</p>
      </form>

      <section className="section xp-paper" aria-labelledby="xp-paper-title">
        <h2 id="xp-paper-title">{tx('haccp.xp.paperTitle')}</h2>
        <p className="muted xp-lead">{tx('haccp.xp.paperLead')}</p>
        <button type="button" className="btn" onClick={() => setPaper(true)}><Printer size={20} strokeWidth={2.25} aria-hidden />{tx('haccp.xp.paperBtn')}</button>
      </section>
      <Sheet title={tx('haccp.xp.paperSheet')} open={paper} onClose={() => setPaper(false)}>
        {paper && <PaperForm templates={templates.data?.filter((t) => !t.archived) ?? []} siteId={siteId} onDone={() => setPaper(false)} />}
      </Sheet>

      {canLink && <LinkSection range={range} templateIds={templateIds} includeStaff={opts.includeStaff} siteId={siteId} siteName={activeSites.find((x) => x.id === siteId)?.name} disabled={!!rangeError || noneChosen} />}
    </div>
  );
}

/** The empty paper form: one template, its units (all by default), a start day and 1 to 31 days. */
function PaperForm({ templates, siteId, onDone }: { templates: Template[]; siteId: string | null; onDone: () => void }) {
  const tx = useText();
  const units = useQuery({ queryKey: ['export-units'], queryFn: () => api<Unit[]>('/exports/units') });
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = every unit
  const [from, setFrom] = useState(() => iso(new Date()));
  const [dayCount, setDayCount] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const forTemplate = units.data?.filter((u) => u.templateIds.includes(templateId) && (!siteId || u.siteId === siteId)) ?? [];
  const daysError = !Number.isInteger(dayCount) || dayCount < 1 || dayCount > 31 ? tx('haccp.xp.daysError') : undefined;

  function toggle(id: string) {
    const next = new Set(picked ?? forTemplate.map((u) => u.id));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next.size === forTemplate.length ? null : next);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    if (daysError || !templateId || picked?.size === 0) return;
    setBusy(true);
    setError(undefined);
    const q = new URLSearchParams({ templateId, from, days: String(dayCount), ...(picked ? { equipmentIds: [...picked].join(',') } : {}), ...(siteId ? { siteId } : {}) });
    const res = await fetch(`/api/v1/exports/blank-form.pdf?${q}`, { credentials: 'same-origin' }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const p = (await res?.json().catch(() => null)) as { title?: string; detail?: string } | null;
      return setError(p ? [p.title, p.detail].filter(Boolean).join(' ') : tx('haccp.xp.noConnection'));
    }
    save(await res.blob(), fileName(res, 'Papierformular.pdf'));
    onDone();
  }

  if (!templates.length) return <p className="muted">{tx('haccp.xp.noChecksShort')}</p>;
  return (
    <form className="form xp-paperform" noValidate onSubmit={(e) => void create(e)} aria-label={tx('haccp.xp.paperBtn')}>
      <div className="field">
        <label htmlFor="xp-paper-tpl">{tx('haccp.xp.check')}</label>
        <select id="xp-paper-tpl" className="select" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setPicked(null); }}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {forTemplate.length > 0 && (
        <fieldset className="xp-units">
          <legend className="label">{tx('haccp.xp.units')}</legend>
          <ul className="check-list">
            {forTemplate.map((u) => <li key={u.id}><label className="check"><input type="checkbox" checked={picked === null || picked.has(u.id)} onChange={() => toggle(u.id)} /> {u.name}</label></li>)}
          </ul>
          {picked?.size === 0 && <p className="error" role="alert">{tx('haccp.xp.pickUnit')}</p>}
        </fieldset>
      )}
      <div className="xp-dates">
        <Field label={tx('haccp.xp.firstDay')} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label={tx('haccp.xp.days')} type="number" inputMode="numeric" min={1} max={31} value={Number.isNaN(dayCount) ? '' : dayCount} onChange={(e) => setDayCount(e.target.valueAsNumber)} error={daysError} />
      </div>
      <p className="hint">{tx('haccp.xp.paperHint')}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy || !!daysError || !from || picked?.size === 0} aria-busy={busy}><FileText size={20} strokeWidth={2.25} aria-hidden />{tx(busy ? 'haccp.xp.pdfBusy' : 'haccp.xp.printPdf')}</button>
    </form>
  );
}

function linkState(l: Link, tx: Tx, lang: UiLang) {
  const loc = lang === 'en' ? 'en-GB' : 'de-DE';
  if (l.revokedAt) return { word: tx('haccp.xp.revokedOn', { date: new Date(l.revokedAt).toLocaleDateString(loc) }), icon: Ban, live: false };
  if (new Date(l.expiresAt) <= new Date()) return { word: tx('haccp.xp.expiredOn', { date: new Date(l.expiresAt).toLocaleDateString(loc) }), icon: Clock, live: false };
  return { word: tx('haccp.xp.validUntil', { date: new Date(l.expiresAt).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'short' }) }), icon: CircleCheck, live: true };
}

function LinkSection({ range, templateIds, includeStaff, siteId, siteName, disabled }: { range: { from: string; to: string }; templateIds?: string[]; includeStaff: boolean; siteId: string | null; siteName?: string; disabled: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
  const links = useQuery({ queryKey: ['inspector-links'], queryFn: () => api<Link[]>('/exports/inspector-links') });
  const [validDays, setValidDays] = useState(7);
  const [created, setCreated] = useState<{ url: string; label: string }>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The public demo mints no public links on its domain (anyone could put text there).
  const demo = !!useInstanceConfig().data?.demo;

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const label = String(new FormData(e.currentTarget).get('label') ?? '').trim();
    if (!label) return setError(tx('haccp.xp.nameLink'));
    setBusy(true);
    setError(undefined);
    setCopied(false);
    try {
      const r = await api<{ url: string; link: Link }>('/exports/inspector-links', { method: 'POST', body: { label, ...range, templateIds, includeStaff, validDays, siteId } });
      setCreated({ url: r.url, label });
      e.currentTarget?.reset();
      await qc.invalidateQueries({ queryKey: ['inspector-links'] });
    } catch (err) {
      setError(message(err, lang));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(l: Link) {
    if (!window.confirm(tx('haccp.xp.revokeConfirm', { name: l.label }))) return;
    try {
      await api(`/exports/inspector-links/${l.id}/revoke`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['inspector-links'] });
    } catch (err) {
      setError(message(err, lang));
    }
  }

  return (
    <section className="section xp-links" aria-labelledby="xp-links-title">
      <h2 id="xp-links-title">{tx('haccp.xp.linkTitle')}</h2>
      <p className="muted xp-lead">{tx('haccp.xp.linkLead', { from: formatDate(range.from, lang), to: formatDate(range.to, lang), site: siteName ? tx('haccp.xp.linkOnlySite', { name: siteName }) : '', staff: includeStaff ? tx('haccp.xp.linkStaff') : '' })}</p>

      <form className="xp-linkform" noValidate onSubmit={(e) => void create(e)} aria-label={tx('haccp.xp.createLink')}>
        <Field label={tx('haccp.xp.linkName')} name="label" maxLength={120} placeholder={tx('haccp.xp.linkNamePh')} />
        <div className="field">
          <span className="label" id="xp-valid">{tx('haccp.xp.validFor')}</span>
          <div className="segmented" role="group" aria-labelledby="xp-valid">
            {[1, 7, 14, 30].map((d) => <button key={d} type="button" aria-pressed={validDays === d} onClick={() => setValidDays(d)}>{d === 1 ? tx('haccp.xp.day1') : tx('haccp.xp.daysN', { n: d })}</button>)}
          </div>
        </div>
        <button className="btn btn-primary" disabled={busy || disabled || demo} aria-busy={busy} aria-describedby={demo ? 'xp-link-demo' : undefined}><Link2 size={20} strokeWidth={2.25} aria-hidden />{tx('haccp.xp.linkBtn')}</button>
        {demo && <p className="muted" id="xp-link-demo">{tx('haccp.xp.linkDemo')}</p>}
      </form>
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {created && (
        <div className="xp-token" role="status">
          <p><strong>{tx('haccp.xp.linkCreated', { name: created.label })}</strong> {tx('haccp.xp.copyNow')}</p>
          <div className="xp-token-row">
            <input className="input" readOnly value={created.url} aria-label={tx('haccp.xp.linkTitle')} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(created.url).then(() => setCopied(true))}><Copy size={18} strokeWidth={2.25} aria-hidden />{tx(copied ? 'haccp.xp.copied' : 'haccp.xp.copy')}</button>
          </div>
        </div>
      )}

      <h3 className="xp-sub">{tx('haccp.xp.yourLinks')}</h3>
      {links.data?.length === 0 && <p className="muted">{tx('haccp.xp.noLinks')}</p>}
      <ul className="xp-linklist">
        {links.data?.map((l) => {
          const s = linkState(l, tx, lang);
          return (
            <li key={l.id} data-live={s.live}>
              <div className="xp-link-main">
                <strong>{l.label}</strong>
                <span className="meta">{tx('haccp.common.rangeDates', { from: formatDate(l.from, lang), to: formatDate(l.to, lang) })} · {l.siteName ? `${l.siteName} · ` : ''}{l.templateIds ? (l.templateIds.length === 1 ? tx('haccp.xp.check1') : tx('haccp.xp.checkN', { n: l.templateIds.length })) : tx('haccp.xp.allChecksLower')} · {l.useCount === 1 ? tx('haccp.xp.use1') : tx('haccp.xp.useN', { n: l.useCount })}</span>
                <span className="xp-state"><s.icon size={16} strokeWidth={2.5} aria-hidden />{s.word}</span>
              </div>
              {s.live && <button type="button" className="btn btn-ghost" onClick={() => void revoke(l)}>{tx('haccp.xp.revoke')}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
