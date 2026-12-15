import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleCheck, Clock, Copy, FileDown, FileSpreadsheet, Link2 } from 'lucide-react';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import './export.css';

interface Template { id: string; name: string; category: string; archived: boolean }
interface Link { id: string; label: string; from: string; to: string; templateIds: string[] | null; includeStaff: boolean; expiresAt: string; revokedAt: string | null; useCount: number; lastUsedAt: string | null; createdAt: string }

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
  const [range, setRange] = useState(() => rangeOf(3));
  const [preset, setPreset] = useState<number | null>(3);
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = all
  const [opts, setOpts] = useState({ includeStaff: true, includeAllergens: false, includeConcept: true });
  const [busy, setBusy] = useState<'pdf' | 'csv' | null>(null);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const tooLong = days(range.from, range.to) > 366;
  const reversed = range.to < range.from;
  const rangeError = reversed ? 'Das Ende liegt vor dem Beginn.' : tooLong ? 'Höchstens 366 Tage auf einmal.' : undefined;
  const templateIds = picked ? [...picked] : undefined;
  const noneChosen = picked?.size === 0;

  async function download(kind: 'pdf' | 'csv') {
    setBusy(kind);
    setError(undefined);
    setDone(undefined);
    // A file answer, so not through api(): that one reads JSON.
    const res = await (kind === 'pdf'
      ? fetch('/api/v1/exports/inspection.pdf', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...range, templateIds, ...opts }) })
      : fetch(`/api/v1/exports/checks.csv?${new URLSearchParams({ ...range, ...(templateIds ? { templateIds: templateIds.join(',') } : {}) })}`, { credentials: 'same-origin' })
    ).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const p = (await res?.json().catch(() => null)) as { title?: string; detail?: string } | null;
      return setError(p ? [p.title, p.detail].filter(Boolean).join(' ') : 'Keine Verbindung zum Server.');
    }
    save(await res.blob(), fileName(res, kind === 'pdf' ? 'Eigenkontrollen.pdf' : 'Eintraege.csv'));
    setDone(kind === 'pdf' ? `Export ${res.headers.get('x-export-number') ?? ''} ist heruntergeladen. Die Nummer steht auf jeder Seite und im Protokoll.` : 'Die CSV ist heruntergeladen.');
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
      <PageHead title="Export" intro="Das Protokoll für die Lebensmittelkontrolle: als PDF zum Vorlegen, als CSV für Dich, oder als befristeter Link, den die Prüfer:in ohne Anmeldung öffnet." />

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
          <button type="button" className="btn" disabled={!!busy || !!rangeError || noneChosen} aria-busy={busy === 'csv'} onClick={() => void download('csv')}><FileSpreadsheet size={20} strokeWidth={2.25} aria-hidden />CSV laden</button>
        </div>
        <p className="hint xp-hint">Jedes PDF bekommt eine fortlaufende Exportnummer. Im Protokoll steht dazu Zeitraum, wer es erstellt hat und eine Prüfsumme, so lässt sich ein vorgelegtes PDF zuordnen.</p>
      </form>

      {canLink && <LinkSection range={range} templateIds={templateIds} includeStaff={opts.includeStaff} disabled={!!rangeError || noneChosen} />}
    </div>
  );
}

function linkState(l: Link) {
  if (l.revokedAt) return { word: `Widerrufen am ${new Date(l.revokedAt).toLocaleDateString('de-DE')}`, icon: Ban, live: false };
  if (new Date(l.expiresAt) <= new Date()) return { word: `Abgelaufen am ${new Date(l.expiresAt).toLocaleDateString('de-DE')}`, icon: Clock, live: false };
  return { word: `Gültig bis ${new Date(l.expiresAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`, icon: CircleCheck, live: true };
}

function LinkSection({ range, templateIds, includeStaff, disabled }: { range: { from: string; to: string }; templateIds?: string[]; includeStaff: boolean; disabled: boolean }) {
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
      const r = await api<{ url: string; link: Link }>('/exports/inspector-links', { method: 'POST', body: { label, ...range, templateIds, includeStaff, validDays } });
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
      <p className="muted xp-lead">Teilt genau den Ausschnitt von oben (Zeitraum {formatDate(range.from)} bis {formatDate(range.to)}, die gewählten Kontrollen{includeStaff ? ', Nachweise des Teams' : ''}). Die Prüfer:in braucht kein Konto, sieht nur diesen Ausschnitt und kann das PDF laden. Jeder Abruf steht im Protokoll.</p>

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
                <span className="meta">{formatDate(l.from)} bis {formatDate(l.to)} · {l.templateIds ? `${l.templateIds.length} ${l.templateIds.length === 1 ? 'Kontrolle' : 'Kontrollen'}` : 'alle Kontrollen'} · {l.useCount === 1 ? '1 Abruf' : `${l.useCount} Abrufe`}</span>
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
