import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, FileDown, Link2Off, ShieldAlert, ShieldCheck, Thermometer } from 'lucide-react';
import { useParams } from 'react-router';
import type { z } from 'zod';
import type { inspectionView } from '../../../../shared/haccp/exports.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import { BRAND } from '../../../../shared/brand.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import '../../../components/kit/kit.css';
import '../export/export.css';

type View = z.infer<typeof inspectionView>;

const when = (s: string) => new Date(s).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const STATE_WORD: Record<string, string> = { ok: 'Aktuell', soon: 'Bald fällig', due: 'Fällig', missing: 'Fehlt' };

/** Public page behind an inspector link, no sign-in: exactly the shared slice of the record, read only. */
export function InspectPage() {
  useTitle('Prüfung');
  const { token = '' } = useParams();
  const view = useQuery({ queryKey: ['inspect', token], queryFn: () => api<View>(`/inspect/${encodeURIComponent(token)}`), retry: false, staleTime: Infinity });

  if (view.isPending) return <main className="page ins" aria-busy="true" />;
  if (view.isError) {
    const gone = view.error instanceof ApiError && (view.error.problem.status === 410 || view.error.problem.status === 404);
    return (
      <main className="page ins">
        <InsHead />
        <h1 className="sr-only">Protokoll für die Lebensmittelkontrolle</h1>
        <EmptyState icon={Link2Off} title={gone ? 'Dieser Link ist nicht mehr gültig' : 'Der Ausschnitt lässt sich gerade nicht laden'}>
          {gone ? 'Er ist abgelaufen, wurde widerrufen oder ist unvollständig. Bitte den Betrieb um einen neuen Link.' : 'Versuche es in einer Minute noch einmal.'}
        </EmptyState>
      </main>
    );
  }
  const v = view.data;
  const tpl = new Map(v.templates.map((t) => [t.id, t]));
  const ChainIcon = v.chain.ok ? ShieldCheck : ShieldAlert;
  // Several sites in one view: name the site with each unit.
  const manySites = new Set(v.entries.map((e) => e.site)).size > 1;

  return (
    <main className="page ins">
      <InsHead />
      <header className="ins-head">
        <div>
          <h1>{v.organization.name}</h1>
          <p className="muted">{[v.organization.address, v.organization.businessType].filter(Boolean).join(' · ')}</p>
        </div>
        <dl className="facts ins-facts">
          <dt>Ausschnitt</dt><dd>{v.label}</dd>
          <dt>Zeitraum</dt><dd>{formatDate(v.from)} bis {formatDate(v.to)}</dd>
          <dt>Standort</dt><dd>{v.site ?? 'Alle Standorte'}</dd>
          <dt>Link gültig bis</dt><dd>{when(v.expiresAt)}</dd>
        </dl>
      </header>

      <section className="ins-chain" data-ok={v.chain.ok} aria-labelledby="ins-chain-title">
        <ChainIcon size={28} strokeWidth={2.25} aria-hidden />
        <div>
          <h2 id="ins-chain-title">{v.chain.ok ? 'Kette intakt' : 'Kette unterbrochen'}</h2>
          <p>{v.chain.ok ? `Alle ${v.chain.count} Einträge des Betriebs nachgerechnet: keiner verändert, keiner fehlt.` : `Bei Eintrag Nr. ${v.chain.brokenAtSeq}: ${v.chain.reason}`}</p>
          {v.chain.headHash && <p className="meta ins-hash">Letzter Eintrag Nr. {v.chain.headSeq}, Hash <span translate="no">{v.chain.headHash}</span></p>}
        </div>
        <a className="btn btn-primary ins-pdf" href={`/api/v1/inspect/${encodeURIComponent(token)}/inspection.pdf`} download><FileDown size={20} strokeWidth={2.25} aria-hidden />PDF laden</a>
      </section>

      <section className="section" aria-labelledby="ins-tpl">
        <h2 id="ins-tpl">Kontrollen im Zeitraum</h2>
        <div className="table-wrap">
          <table className="table ins-table">
            <thead><tr><th>Kontrolle</th><th className="num">Einträge</th><th className="num">Abweichungen</th><th className="num">Versäumt</th><th>Rechtsgrundlage</th></tr></thead>
            <tbody>
              {v.templates.map((t) => (
                <tr key={t.id}>
                  <td data-label="Kontrolle" className="name">{t.name}</td>
                  <td data-label="Einträge" className="num">{t.entries}</td>
                  <td data-label="Abweichungen" className="num">{t.deviations}</td>
                  <td data-label="Versäumt" className="num">{t.missed}</td>
                  <td data-label="Rechtsgrundlage"><a href={t.sourceUrl} rel="noreferrer noopener" target="_blank">{t.legalBasis}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="ins-dev">
        <h2 id="ins-dev">Abweichungen</h2>
        {v.deviations.length === 0 ? <p className="muted">Keine Abweichungen im Zeitraum.</p> : (
          <ul className="ins-devs">
            {v.deviations.map((d) => (
              <li key={d.id}>
                <div className="ins-dev-top"><StatusPill status="deviation" /><span className="meta">{when(d.detectedAt)}</span></div>
                <p><strong>{d.summary}</strong></p>
                <p>Sofortmaßnahme: {d.correctiveAction}</p>
                <p className="muted">{d.status === 'closed' ? `Abgeschlossen: ${d.closeNote ?? ''}` : 'Noch offen'}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-inc">
        <h2 id="ins-inc">Vorfälle</h2>
        {v.incidents.length === 0 ? <p className="muted">Keine Vorfälle im Zeitraum.</p> : (
          <ul className="ins-devs">
            {v.incidents.map((d) => (
              <li key={d.id}>
                <div className="ins-dev-top"><StatusPill status="deviation" /><strong>{d.kind}</strong><span className="meta">{when(d.detectedAt)}{manySites || !v.site ? ` · ${d.site}` : ''}</span></div>
                <p>{d.description}</p>
                <p>Sofortmaßnahme: {d.correctiveAction}</p>
                <p className="muted">Nachkontrolle: {d.followUp} · {d.closed === 'Offen' ? 'Noch offen' : `Abgeschlossen ${d.closed}`}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-find">
        <h2 id="ins-find">Mängel</h2>
        {v.findings.length === 0 ? <p className="muted">Keine Mängel im Zeitraum.</p> : (
          <ul className="ins-devs">
            {v.findings.map((f) => {
              const done = f.state.startsWith('Erledigt');
              const Icon = done ? CircleCheck : CircleAlert;
              return (
                <li key={f.id}>
                  <div className="ins-dev-top"><span className="ins-word" data-done={done}><Icon size={16} strokeWidth={2.5} aria-hidden />{done ? 'Erledigt' : 'Offen'}</span><strong>{f.title}</strong></div>
                  <p className="meta">{f.site} · festgestellt {f.foundAt}{f.responsible ? ` · zuständig ${f.responsible}` : ''}{f.dueOn ? ` · Frist ${f.dueOn}` : ''}</p>
                  <p>{f.state}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-alarm">
        <h2 id="ins-alarm">Fühler-Alarme</h2>
        {v.sensorAlarms.length === 0 ? <p className="muted">Keine Fühler-Alarme im Zeitraum.</p> : (
          <ul className="ins-devs">
            {v.sensorAlarms.map((a) => (
              <li key={a.id}>
                <div className="ins-dev-top"><span className="ins-word"><Thermometer size={16} strokeWidth={2.5} aria-hidden />{a.kind}</span><strong>{a.source}</strong></div>
                <p className="meta">Seit {a.since}{a.peak ? ` · Höchstwert ${a.peak}` : ''}{manySites || !v.site ? ` · ${a.site}` : ''}</p>
                <p>Ende: {a.end}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="meta">Ein Fühler erfasst nur Werte im Grenzwert. Jede Abweichung misst und dokumentiert eine Person von Hand.</p>
      </section>

      {v.templates.map((t) => {
        const rows = v.entries.filter((e) => e.templateId === t.id);
        return (
          <section className="section" key={t.id} aria-labelledby={`ins-t-${t.id}`}>
            <h2 id={`ins-t-${t.id}`}>{t.name}</h2>
            {rows.length === 0 ? <p className="muted">Keine Einträge im Zeitraum.</p> : (
              <div className="table-wrap">
                <table className="table ins-table ins-entries">
                  <thead><tr><th>Nr.</th><th>Zeit</th><th>Gerät</th><th>Werte</th><th>Ergebnis</th><th>Kennzeichen</th><th>Kürzel</th><th>Sofortmaßnahme</th><th>Bemerkung</th></tr></thead>
                  <tbody>
                    {rows.map((e) => {
                      const marks = [e.late && 'nachgetragen', e.corrected && 'korrigiert', ...e.marks].filter(Boolean).join(', ');
                      const unit = [manySites && e.site, e.equipmentName].filter(Boolean).join(' · ');
                      return (
                      <tr key={e.seq} data-dev={e.outcome === 'deviation'}>
                        <td data-label="Nr." className="num">{e.seq}</td>
                        <td data-label="Zeit" className="ins-when">{when(e.performedAt)}</td>
                        <td data-label="Gerät" data-empty={!unit}>{unit || '–'}</td>
                        <td data-label="Werte" className="ins-values">{e.values}</td>
                        <td data-label="Ergebnis"><StatusPill status={e.outcome === 'ok' ? 'ok' : 'deviation'} /></td>
                        <td data-label="Kennzeichen" data-empty={!marks}>{marks || '–'}</td>
                        <td data-label="Kürzel">{e.performer}</td>
                        <td data-label="Sofortmaßnahme" data-empty={!e.correctiveAction}>{e.correctiveAction ?? '–'}</td>
                        <td data-label="Bemerkung" data-empty={!e.note}>{e.note ?? '–'}</td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      {v.staff && (
        <section className="section" aria-labelledby="ins-staff">
          <h2 id="ins-staff">Nachweise des Teams</h2>
          <div className="table-wrap">
            <table className="table ins-table">
              <thead><tr><th>Name</th>{v.staff[0]?.records.map((r) => <th key={r.kind}>{r.kind}</th>)}</tr></thead>
              <tbody>
                {v.staff.map((p) => (
                  <tr key={p.name}>
                    <td data-label="Name" className="name">{p.name}</td>
                    {p.records.map((r) => <td key={r.kind} data-label={r.kind}>{STATE_WORD[r.state] ?? r.state}{r.doneOn ? `, vom ${formatDate(r.doneOn)}` : ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="meta ins-foot">Nur lesen. Der Betrieb hat diesen Ausschnitt freigegeben; jeder Abruf wird protokolliert. {tpl.size} {tpl.size === 1 ? 'Kontrolle' : 'Kontrollen'}, {v.entries.length} Einträge.</p>
    </main>
  );
}

function InsHead() {
  return (
    <div className="ins-brand">
      <img src="/logo.svg" alt="" width={32} height={32} />
      <span><strong>{BRAND.name}</strong> · Protokoll für die Lebensmittelkontrolle</span>
    </div>
  );
}
