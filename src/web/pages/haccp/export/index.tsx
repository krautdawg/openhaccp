import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleCheck, Clock, Copy, FileDown, FileSpreadsheet, FileText, Link2, Printer, Table2 } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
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
const PRESETS = [
  { label: '1 Monat', months: 1 },
  { label: '3 Monate', months: 3 },
  { label: '12 Monate', months: 12 },
];
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
const message = (err: unknown) => (err instanceof ApiError ? [err.problem.title, err.problem.detail ?? err.problem.errors?.[0]?.message].filter(Boolean).join(' ') : 'Das hat nicht geklappt.');

function save(blob: Blob, name: string) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const fileName = (res: Response, fallback: string) => /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallback;

/** Export (lane L6): the record as PDF or CSV for a chosen range and checks, and time-limited inspector links. */
export function ExportPage({ me }: { me: Me }) {
  useTitle('Export');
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
  const rangeError = reversed ? 'Das Ende liegt vor dem Beginn.' : tooLong ? 'Höchstens 366 Tage auf einmal.' : undefined;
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
      return setError(p ? [p.title, p.detail].filter(Boolean).join(' ') : 'Keine Verbindung zum Server.');
    }
    save(await res.blob(), fileName(res, kind === 'pdf' ? 'Eigenkontrollen.pdf' : `Eintraege.${kind}`));
    setDone(kind === 'pdf' ? `Export ${res.headers.get('x-export-number') ?? ''} ist heruntergeladen. Die Nummer steht auf jeder Seite und im Protokoll.` : kind === 'csv' ? 'Die CSV ist heruntergeladen.' : 'Die Tabelle ist heruntergeladen. Temperaturen und Zeiten sind darin echte Zahlen, Du kannst also direkt sortieren und rechnen.');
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
      <PageHead title="Export" intro="Das Protokoll für die Lebensmittelkontrolle: als PDF zum Vorlegen, als Tabelle für Dich, oder als befristeter Link, den die Prüfer:in ohne Anmeldung öffnet." />

      <form className="xp" noValidate onSubmit={(e) => { e.preventDefault(); void download('pdf'); }} aria-label="Ausschnitt wählen">
        <fieldset className="xp-block">
          <legend>Zeitraum</legend>
          <div className="segmented" role="group" aria-label="Schnellwahl">
            {PRESETS.map((p) => (
              <button key={p.months} type="button" aria-pressed={preset === p.months} onClick={() => { setRange(rangeOf(p.months)); setPreset(p.months); }}>{p.label}</button>
            ))}
          </div>
          <div className="xp-dates">
            <Field label="Von" type="date" value={range.from} max={range.to} onChange={(e) => { setRange({ ...range, from: e.target.value }); setPreset(null); }} />
            <Field label="Bis" type="date" value={range.to} min={range.from} onChange={(e) => { setRange({ ...range, to: e.target.value }); setPreset(null); }} error={rangeError} />
          </div>
        </fieldset>

        {activeSites.length > 1 && (
          <fieldset className="xp-block">
            <legend>Standort</legend>
            <div className="segmented xp-sites" role="group" aria-label="Standort wählen">
              <button type="button" aria-pressed={siteId === null} onClick={() => setSiteId(null)}>Alle Standorte</button>
              {activeSites.map((x) => <button key={x.id} type="button" aria-pressed={siteId === x.id} onClick={() => setSiteId(x.id)}>{x.name}</button>)}
            </div>
            <p className="hint">{siteId ? 'Nur die Einträge, Vorfälle, Mängel und Fühler-Alarme dieses Standorts.' : 'Das PDF bekommt für jeden Standort einen eigenen Teil.'}</p>
          </fieldset>
        )}

        <fieldset className="xp-block">
          <legend>Kontrollen</legend>
          {templates.isError && <div className="alert alert-error" role="alert">{message(templates.error)}</div>}
          {templates.data?.length === 0 && <p className="muted">Noch keine Kontrollen angelegt. Lege sie unter Plan an; bis dahin enthält der Export nur das Deckblatt.</p>}
          {!!templates.data?.length && (
            <ul className="check-list xp-checks">
              <li><label className="check"><input type="checkbox" checked={picked === null} onChange={() => setPicked(picked === null ? new Set() : null)} /> <strong>Alle Kontrollen</strong></label></li>
              {templates.data.map((t) => (
                <li key={t.id}><label className="check"><input type="checkbox" checked={picked === null || picked.has(t.id)} onChange={() => toggle(t.id)} /> {t.name}{t.archived && <span className="muted"> (archiviert)</span>}</label></li>
              ))}
            </ul>
          )}
          {noneChosen && <p className="error" role="alert">Wähle mindestens eine Kontrolle.</p>}
        </fieldset>

        <fieldset className="xp-block">
          <legend>Im PDF dazu</legend>
          <ul className="check-list">
            <li><label className="check"><input type="checkbox" checked={opts.includeStaff} onChange={(e) => setOpts({ ...opts, includeStaff: e.target.checked })} /> Nachweise des Teams (IfSG-Belehrung, Hygieneschulung)</label></li>
            <li><label className="check"><input type="checkbox" checked={opts.includeAllergens} onChange={(e) => setOpts({ ...opts, includeAllergens: e.target.checked })} /> Allergene der Speisen</label></li>
            <li><label className="check"><input type="checkbox" checked={opts.includeConcept} onChange={(e) => setOpts({ ...opts, includeConcept: e.target.checked })} /> Version des HACCP-Konzepts</label></li>
          </ul>
        </fieldset>

        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {done && <div className="alert alert-ok" role="status"><CircleCheck size={18} strokeWidth={2.5} aria-hidden className="xp-ico" />{done}</div>}
        <div className="xp-actions">
          <button className="btn btn-primary" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'pdf'}><FileDown size={20} strokeWidth={2.25} aria-hidden />{busy === 'pdf' ? 'PDF wird erstellt …' : 'Kontroll-PDF erstellen'}</button>
          <button type="button" className="btn" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'xlsx'} onClick={() => void download('xlsx')}><Table2 size={20} strokeWidth={2.25} aria-hidden />Tabelle (XLSX)</button>
          <button type="button" className="btn" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'csv'} onClick={() => void download('csv')}><FileSpreadsheet size={20} strokeWidth={2.25} aria-hidden />CSV</button>
        </div>
        <p className="hint xp-hint">Jedes PDF bekommt eine fortlaufende Exportnummer. Im Protokoll steht dazu Zeitraum, wer es erstellt hat und eine Prüfsumme, so lässt sich ein vorgelegtes PDF zuordnen.</p>
      </form>

      <section className="section xp-paper" aria-labelledby="xp-paper-title">
        <h2 id="xp-paper-title">Papierformular für den Ausfall</h2>
        <p className="muted xp-lead">Strom weg, Netz weg, Tablet kaputt? Dann schreibt Ihr auf Papier weiter. Druck das Blatt vorher aus, zum Beispiel wenn ein Stromausfall angekündigt ist. Danach überträgst Du die Werte in die App.</p>
        <button type="button" className="btn" onClick={() => setPaper(true)}><Printer size={20} strokeWidth={2.25} aria-hidden />Papierformular erstellen</button>
      </section>
      <Sheet title="Papierformular" open={paper} onClose={() => setPaper(false)}>
        {paper && <PaperForm templates={templates.data?.filter((t) => !t.archived) ?? []} siteId={siteId} onDone={() => setPaper(false)} />}
      </Sheet>

      {canLink && <LinkSection range={range} templateIds={templateIds} includeStaff={opts.includeStaff} siteId={siteId} siteName={activeSites.find((x) => x.id === siteId)?.name} disabled={!!rangeError || noneChosen} />}
    </div>
  );
}

/** The empty paper form: one template, its units (all by default), a start day and 1 to 31 days. */
function PaperForm({ templates, siteId, onDone }: { templates: Template[]; siteId: string | null; onDone: () => void }) {
  const units = useQuery({ queryKey: ['export-units'], queryFn: () => api<Unit[]>('/exports/units') });
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? '');
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = every unit
  const [from, setFrom] = useState(() => iso(new Date()));
  const [dayCount, setDayCount] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const forTemplate = units.data?.filter((u) => u.templateIds.includes(templateId) && (!siteId || u.siteId === siteId)) ?? [];
  const daysError = !Number.isInteger(dayCount) || dayCount < 1 || dayCount > 31 ? 'Zwischen 1 und 31 Tagen.' : undefined;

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
      return setError(p ? [p.title, p.detail].filter(Boolean).join(' ') : 'Keine Verbindung zum Server.');
    }
    save(await res.blob(), fileName(res, 'Papierformular.pdf'));
    onDone();
  }

  if (!templates.length) return <p className="muted">Noch keine Kontrollen angelegt. Lege sie unter Plan an.</p>;
  return (
    <form className="form xp-paperform" noValidate onSubmit={(e) => void create(e)} aria-label="Papierformular erstellen">
      <div className="field">
        <label htmlFor="xp-paper-tpl">Kontrolle</label>
        <select id="xp-paper-tpl" className="select" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setPicked(null); }}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {forTemplate.length > 0 && (
        <fieldset className="xp-units">
          <legend className="label">Geräte</legend>
          <ul className="check-list">
            {forTemplate.map((u) => <li key={u.id}><label className="check"><input type="checkbox" checked={picked === null || picked.has(u.id)} onChange={() => toggle(u.id)} /> {u.name}</label></li>)}
          </ul>
          {picked?.size === 0 && <p className="error" role="alert">Wähle mindestens ein Gerät.</p>}
        </fieldset>
      )}
      <div className="xp-dates">
        <Field label="Erster Tag" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="Tage" type="number" inputMode="numeric" min={1} max={31} value={Number.isNaN(dayCount) ? '' : dayCount} onChange={(e) => setDayCount(e.target.valueAsNumber)} error={daysError} />
      </div>
      <p className="hint">Je Tag und Termin eine Zeile pro Gerät, mit Grenzwert und Rechtsgrundlage. Ruhetage sind markiert. Das Blatt enthält keine Daten und wird nicht protokolliert.</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy || !!daysError || !from || picked?.size === 0} aria-busy={busy}><FileText size={20} strokeWidth={2.25} aria-hidden />{busy ? 'PDF wird erstellt …' : 'PDF zum Ausdrucken'}</button>
    </form>
  );
}

function linkState(l: Link) {
  if (l.revokedAt) return { word: `Widerrufen am ${new Date(l.revokedAt).toLocaleDateString('de-DE')}`, icon: Ban, live: false };
  if (new Date(l.expiresAt) <= new Date()) return { word: `Abgelaufen am ${new Date(l.expiresAt).toLocaleDateString('de-DE')}`, icon: Clock, live: false };
  return { word: `Gültig bis ${new Date(l.expiresAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`, icon: CircleCheck, live: true };
}

function LinkSection({ range, templateIds, includeStaff, siteId, siteName, disabled }: { range: { from: string; to: string }; templateIds?: string[]; includeStaff: boolean; siteId: string | null; siteName?: string; disabled: boolean }) {
  const qc = useQueryClient();
  const links = useQuery({ queryKey: ['inspector-links'], queryFn: () => api<Link[]>('/exports/inspector-links') });
  const [validDays, setValidDays] = useState(7);
  const [created, setCreated] = useState<{ url: string; label: string }>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const label = String(new FormData(e.currentTarget).get('label') ?? '').trim();
    if (!label) return setError('Gib dem Link einen Namen, zum Beispiel „Kontrolle Oktober“.');
    setBusy(true);
    setError(undefined);
    setCopied(false);
    try {
      const r = await api<{ url: string; link: Link }>('/exports/inspector-links', { method: 'POST', body: { label, ...range, templateIds, includeStaff, validDays, siteId } });
      setCreated({ url: r.url, label });
      e.currentTarget?.reset();
      await qc.invalidateQueries({ queryKey: ['inspector-links'] });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  async function revoke(l: Link) {
    if (!window.confirm(`Link „${l.label}“ widerrufen? Wer ihn danach öffnet, sieht nichts mehr.`)) return;
    try {
      await api(`/exports/inspector-links/${l.id}/revoke`, { method: 'POST' });
      await qc.invalidateQueries({ queryKey: ['inspector-links'] });
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <section className="section xp-links" aria-labelledby="xp-links-title">
      <h2 id="xp-links-title">Prüf-Link</h2>
      <p className="muted xp-lead">Teilt genau den Ausschnitt von oben (Zeitraum {formatDate(range.from)} bis {formatDate(range.to)}, {siteName ? `nur ${siteName}, ` : ''}die gewählten Kontrollen{includeStaff ? ', Nachweise des Teams' : ''}). Die Prüfer:in braucht kein Konto, sieht nur diesen Ausschnitt und kann das PDF laden. Jeder Abruf steht im Protokoll.</p>

      <form className="xp-linkform" noValidate onSubmit={(e) => void create(e)} aria-label="Prüf-Link erzeugen">
        <Field label="Name des Links" name="label" maxLength={120} placeholder="Kontrolle Oktober" />
        <div className="field">
          <span className="label" id="xp-valid">Gültig für</span>
          <div className="segmented" role="group" aria-labelledby="xp-valid">
            {[1, 7, 14, 30].map((d) => <button key={d} type="button" aria-pressed={validDays === d} onClick={() => setValidDays(d)}>{d === 1 ? '1 Tag' : `${d} Tage`}</button>)}
          </div>
        </div>
        <button className="btn btn-primary" disabled={busy || disabled} aria-busy={busy}><Link2 size={20} strokeWidth={2.25} aria-hidden />Link erzeugen</button>
      </form>
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {created && (
        <div className="xp-token" role="status">
          <p><strong>Link „{created.label}“ erzeugt.</strong> Kopiere ihn jetzt: Er wird nur dieses eine Mal angezeigt.</p>
          <div className="xp-token-row">
            <input className="input" readOnly value={created.url} aria-label="Prüf-Link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(created.url).then(() => setCopied(true))}><Copy size={18} strokeWidth={2.25} aria-hidden />{copied ? 'Kopiert' : 'Kopieren'}</button>
          </div>
        </div>
      )}

      <h3 className="xp-sub">Deine Links</h3>
      {links.data?.length === 0 && <p className="muted">Noch kein Link. Erzeuge einen, wenn die Kontrolle die Unterlagen vorab sehen möchte.</p>}
      <ul className="xp-linklist">
        {links.data?.map((l) => {
          const s = linkState(l);
          return (
            <li key={l.id} data-live={s.live}>
              <div className="xp-link-main">
                <strong>{l.label}</strong>
                <span className="meta">{formatDate(l.from)} bis {formatDate(l.to)} · {l.siteName ? `${l.siteName} · ` : ''}{l.templateIds ? `${l.templateIds.length} ${l.templateIds.length === 1 ? 'Kontrolle' : 'Kontrollen'}` : 'alle Kontrollen'} · {l.useCount === 1 ? '1 Abruf' : `${l.useCount} Abrufe`}</span>
                <span className="xp-state"><s.icon size={16} strokeWidth={2.5} aria-hidden />{s.word}</span>
              </div>
              {s.live && <button type="button" className="btn btn-ghost" onClick={() => void revoke(l)}>Widerrufen</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
