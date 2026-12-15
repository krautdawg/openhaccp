import { useQuery } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, FileDown, Link2Off, ShieldAlert, ShieldCheck, Thermometer } from 'lucide-react';
import { useParams } from 'react-router';
import type { z } from 'zod';
import type { inspectionView } from '../../../../shared/haccp/exports.ts';
import { basisText, formatDate } from '../../../../shared/haccp/format.ts';
import { BRAND } from '../../../../shared/brand.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import '../../../components/kit/kit.css';
import '../export/export.css';

type View = z.infer<typeof inspectionView>;

const COLS = ['haccp.ins.col.no', 'haccp.ins.col.time', 'haccp.ins.col.unit', 'haccp.ins.col.values', 'haccp.ins.col.result', 'haccp.ins.col.marks', 'haccp.ins.col.initials', 'haccp.ins.col.corrective', 'haccp.ins.col.note'] as const;

const when = (s: string, lang: UiLang) => new Date(s).toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const STATE_WORD: Record<string, TextKey> = { ok: 'haccp.ins.state.ok', soon: 'haccp.ins.state.soon', due: 'haccp.ins.state.due', missing: 'haccp.ins.state.missing' };

/** Public page behind an inspector link, no sign-in: exactly the shared slice of the record, read only. */
export function InspectPage() {
  const tx = useText();
  const { lang } = useUiLang();
  useTitle(tx('haccp.ins.title'));
  const { token = '' } = useParams();
  const view = useQuery({ queryKey: ['inspect', token], queryFn: () => api<View>(`/inspect/${encodeURIComponent(token)}`), retry: false, staleTime: Infinity });

  if (view.isPending) return <main className="page ins" aria-busy="true" />;
  if (view.isError) {
    const gone = view.error instanceof ApiError && (view.error.problem.status === 410 || view.error.problem.status === 404);
    return (
      <main className="page ins">
        <InsHead />
        <h1 className="sr-only">{tx('haccp.ins.heading')}</h1>
        <EmptyState icon={Link2Off} title={tx(gone ? 'haccp.ins.gone' : 'haccp.ins.loadFail')}>
          {tx(gone ? 'haccp.ins.goneHint' : 'haccp.ins.retry')}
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
          <dt>{tx('haccp.ins.slice')}</dt><dd>{v.label}</dd>
          <dt>{tx('haccp.ins.period')}</dt><dd>{tx('haccp.common.rangeDates', { from: formatDate(v.from, lang), to: formatDate(v.to, lang) })}</dd>
          <dt>{tx('haccp.common.site')}</dt><dd>{v.site ?? tx('haccp.common.allSites')}</dd>
          <dt>{tx('haccp.ins.validUntil')}</dt><dd>{when(v.expiresAt, lang)}</dd>
        </dl>
      </header>

      <section className="ins-chain" data-ok={v.chain.ok} aria-labelledby="ins-chain-title">
        <ChainIcon size={28} strokeWidth={2.25} aria-hidden />
        <div>
          <h2 id="ins-chain-title">{tx(v.chain.ok ? 'haccp.ins.chainOk' : 'haccp.ins.chainBroken')}</h2>
          <p>{v.chain.ok ? tx('haccp.ins.chainOkText', { n: v.chain.count }) : tx('haccp.ins.chainBrokenText', { seq: v.chain.brokenAtSeq ?? '?', reason: v.chain.reason ?? '' })}</p>
          {v.chain.headHash && <p className="meta ins-hash">{tx('haccp.ins.lastEntry', { seq: v.chain.headSeq ?? '?' })} <span translate="no">{v.chain.headHash}</span></p>}
        </div>
        <a className="btn btn-primary ins-pdf" href={`/api/v1/inspect/${encodeURIComponent(token)}/inspection.pdf`} download><FileDown size={20} strokeWidth={2.25} aria-hidden />{tx('haccp.ins.pdf')}</a>
      </section>

      <section className="section" aria-labelledby="ins-tpl">
        <h2 id="ins-tpl">{tx('haccp.ins.checks')}</h2>
        <div className="table-wrap">
          <table className="table ins-table">
            <thead><tr><th>{tx('haccp.ins.check')}</th><th className="num">{tx('haccp.ins.entries')}</th><th className="num">{tx('haccp.ins.deviations')}</th><th className="num">{tx('haccp.ins.missed')}</th><th>{tx('haccp.ins.basis')}</th></tr></thead>
            <tbody>
              {v.templates.map((t) => (
                <tr key={t.id}>
                  <td data-label={tx('haccp.ins.check')} className="name">{t.name}</td>
                  <td data-label={tx('haccp.ins.entries')} className="num">{t.entries}</td>
                  <td data-label={tx('haccp.ins.deviations')} className="num">{t.deviations}</td>
                  <td data-label={tx('haccp.ins.missed')} className="num">{t.missed}</td>
                  <td data-label={tx('haccp.ins.basis')}><a href={t.sourceUrl} rel="noreferrer noopener" target="_blank">{basisText(t.legalBasis, lang)}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section" aria-labelledby="ins-dev">
        <h2 id="ins-dev">{tx('haccp.ins.deviations')}</h2>
        {v.deviations.length === 0 ? <p className="muted">{tx('haccp.ins.noDeviations')}</p> : (
          <ul className="ins-devs">
            {v.deviations.map((d) => (
              <li key={d.id}>
                <div className="ins-dev-top"><StatusPill status="deviation" /><span className="meta">{when(d.detectedAt, lang)}</span></div>
                <p><strong>{d.summary}</strong></p>
                <p>{tx('haccp.ins.corrective', { text: d.correctiveAction })}</p>
                <p className="muted">{d.status === 'closed' ? tx('haccp.ins.closedNote', { note: d.closeNote ?? '' }) : tx('haccp.ins.stillOpen')}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-inc">
        <h2 id="ins-inc">{tx('haccp.ins.incidents')}</h2>
        {v.incidents.length === 0 ? <p className="muted">{tx('haccp.ins.noIncidents')}</p> : (
          <ul className="ins-devs">
            {v.incidents.map((d) => (
              <li key={d.id}>
                <div className="ins-dev-top"><StatusPill status="deviation" /><strong>{d.kind}</strong><span className="meta">{when(d.detectedAt, lang)}{manySites || !v.site ? ` · ${d.site}` : ''}</span></div>
                <p>{d.description}</p>
                <p>{tx('haccp.ins.corrective', { text: d.correctiveAction })}</p>
                <p className="muted">{tx('haccp.ins.followUp', { text: d.followUp })} · {d.closed === 'Offen' ? tx('haccp.ins.stillOpen') : tx('haccp.ins.closedOn', { date: d.closed })}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-find">
        <h2 id="ins-find">{tx('haccp.ins.findings')}</h2>
        {v.findings.length === 0 ? <p className="muted">{tx('haccp.ins.noFindings')}</p> : (
          <ul className="ins-devs">
            {v.findings.map((f) => {
              const done = f.state.startsWith('Erledigt');
              const Icon = done ? CircleCheck : CircleAlert;
              return (
                <li key={f.id}>
                  <div className="ins-dev-top"><span className="ins-word" data-done={done}><Icon size={16} strokeWidth={2.5} aria-hidden />{tx(done ? 'haccp.ins.done' : 'haccp.ins.open')}</span><strong>{f.title}</strong></div>
                  <p className="meta">{f.site} · {tx('haccp.ins.foundAt', { date: f.foundAt })}{f.responsible ? ` · ${tx('haccp.ins.responsible', { name: f.responsible })}` : ''}{f.dueOn ? ` · ${tx('haccp.ins.deadline', { date: f.dueOn })}` : ''}</p>
                  <p>{f.state}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby="ins-alarm">
        <h2 id="ins-alarm">{tx('haccp.ins.alarms')}</h2>
        {v.sensorAlarms.length === 0 ? <p className="muted">{tx('haccp.ins.noAlarms')}</p> : (
          <ul className="ins-devs">
            {v.sensorAlarms.map((a) => (
              <li key={a.id}>
                <div className="ins-dev-top"><span className="ins-word"><Thermometer size={16} strokeWidth={2.5} aria-hidden />{a.kind}</span><strong>{a.source}</strong></div>
                <p className="meta">{tx('haccp.ins.since', { date: a.since })}{a.peak ? ` · ${tx('haccp.ins.peak', { value: a.peak })}` : ''}{manySites || !v.site ? ` · ${a.site}` : ''}</p>
                <p>{tx('haccp.ins.end', { text: a.end })}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="meta">{tx('haccp.ins.sensorNote')}</p>
      </section>

      {v.templates.map((t) => {
        const rows = v.entries.filter((e) => e.templateId === t.id);
        return (
          <section className="section" key={t.id} aria-labelledby={`ins-t-${t.id}`}>
            <h2 id={`ins-t-${t.id}`}>{t.name}</h2>
            {rows.length === 0 ? <p className="muted">{tx('haccp.ins.noEntries')}</p> : (
              <div className="table-wrap">
                <table className="table ins-table ins-entries">
                  <thead><tr>{COLS.map((c) => <th key={c}>{tx(c)}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((e) => {
                      const marks = [e.late && tx('haccp.ins.late'), e.corrected && tx('haccp.ins.corrected'), ...e.marks].filter(Boolean).join(', ');
                      const unit = [manySites && e.site, e.equipmentName].filter(Boolean).join(' · ');
                      return (
                      <tr key={e.seq} data-dev={e.outcome === 'deviation'}>
                        <td data-label={tx(COLS[0])} className="num">{e.seq}</td>
                        <td data-label={tx(COLS[1])} className="ins-when">{when(e.performedAt, lang)}</td>
                        <td data-label={tx(COLS[2])} data-empty={!unit}>{unit || '–'}</td>
                        <td data-label={tx(COLS[3])} className="ins-values">{e.values}</td>
                        <td data-label={tx(COLS[4])}><StatusPill status={e.outcome === 'ok' ? 'ok' : 'deviation'} /></td>
                        <td data-label={tx(COLS[5])} data-empty={!marks}>{marks || '–'}</td>
                        <td data-label={tx(COLS[6])}>{e.performer}</td>
                        <td data-label={tx(COLS[7])} data-empty={!e.correctiveAction}>{e.correctiveAction ?? '–'}</td>
                        <td data-label={tx(COLS[8])} data-empty={!e.note}>{e.note ?? '–'}</td>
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
          <h2 id="ins-staff">{tx('haccp.ins.staff')}</h2>
          <div className="table-wrap">
            <table className="table ins-table">
              <thead><tr><th>{tx('haccp.common.name')}</th>{v.staff[0]?.records.map((r) => <th key={r.kind}>{r.kind}</th>)}</tr></thead>
              <tbody>
                {v.staff.map((p) => (
                  <tr key={p.name}>
                    <td data-label={tx('haccp.common.name')} className="name">{p.name}</td>
                    {p.records.map((r) => <td key={r.kind} data-label={r.kind}>{r.state in STATE_WORD ? tx(STATE_WORD[r.state]!) : r.state}{r.doneOn ? tx('haccp.ins.of', { date: formatDate(r.doneOn, lang) }) : ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="meta ins-foot">{tx('haccp.ins.foot', { checks: tx(tpl.size === 1 ? 'haccp.ins.check1' : 'haccp.ins.checkN', { n: tpl.size }), n: v.entries.length })}</p>
    </main>
  );
}

function InsHead() {
  const tx = useText();
  return (
    <div className="ins-brand">
      <img src="/logo.svg" alt="" width={32} height={32} />
      <span><strong>{BRAND.name}</strong> · {tx('haccp.ins.heading')}</span>
    </div>
  );
}
