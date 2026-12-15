import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, PencilLine, ShieldCheck } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/haccp/format.ts';
import type { ConceptOverview, ConceptStepOut, ConceptVersion } from '../../../../shared/haccp/concept.ts';
import { label } from '../../../../shared/haccp/labels.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ConceptEditor } from './Editor.tsx';
import './concept.css';


/** One step as the inspector reads it: number, step, class, then the facts in a fixed order. */
export function StepList({ steps }: { steps: ConceptStepOut[] }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <ol className="cc-steps">
      {steps.map((s, i) => (
        <li key={s.id}>
          <div className="cc-step-head">
            <span className="cc-num" aria-hidden>{i + 1}</span>
            <h3>{s.processStep}</h3>
            <span className="cc-class" data-c={s.classification} title={label(lang, 'CLASSIFICATION', s.classification)}>{s.classification}<span className="sr-only">: {label(lang, 'CLASSIFICATION', s.classification)}</span></span>
          </div>
          <dl className="cc-facts">
            <dt>{tx('haccp.cc.hazard')}</dt><dd>{s.hazard} <span className="meta">({label(lang, 'HAZARD_KIND', s.hazardKind)})</span></dd>
            <dt>{tx('haccp.cc.control')}</dt><dd>{s.controlMeasure}</dd>
            {s.criticalLimit && <><dt>{tx('haccp.cc.limit')}</dt><dd><b>{s.criticalLimit}</b></dd></>}
            {s.monitoring && <><dt>{tx('haccp.cc.monitoring')}</dt><dd>{s.monitoring}{s.templateId && <> · <Link to={`/protokoll?templateId=${s.templateId}`}>{tx('haccp.cc.recordOf', { name: s.templateName ?? '' })}</Link></>}</dd></>}
            {!s.monitoring && s.templateId && <><dt>{tx('haccp.cc.record')}</dt><dd><Link to={`/protokoll?templateId=${s.templateId}`}>{s.templateName}</Link></dd></>}
            {s.correctiveAction && <><dt>{tx('haccp.cc.correction')}</dt><dd>{s.correctiveAction}</dd></>}
            {s.verification && <><dt>{tx('haccp.cc.verification')}</dt><dd>{s.verification}</dd></>}
            {s.responsible && <><dt>{tx('haccp.cc.responsible')}</dt><dd>{s.responsible}</dd></>}
          </dl>
        </li>
      ))}
    </ol>
  );
}

const pdf = (v: { id: string }) => `/api/v1/haccp/concept/versions/${v.id}/pdf`;

function VersionHead({ v }: { v: ConceptVersion }) {
  const tx = useText();
  const { lang } = useUiLang();
  return (
    <div className="cc-band">
      <div>
        <p className="cc-band-title">{tx('haccp.cc.versionN', { n: v.version })} · {v.status === 'released' ? tx('haccp.cc.validFrom', { date: formatDate(v.validFrom, lang) }) : tx('haccp.cc.draft')}</p>
        {v.releasedAt && <p className="meta">{tx('haccp.cc.releasedOn', { date: formatDate(v.releasedAt.slice(0, 10), lang) })}{v.releasedBy && tx('haccp.cc.by', { name: v.releasedBy })}{v.changeNote && ` · ${v.changeNote}`}</p>}
      </div>
      <a className="btn" href={pdf(v)} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden />PDF</a>
    </div>
  );
}

function Scope({ v }: { v: ConceptVersion }) {
  const tx = useText();
  return v.scopeNote ? <section className="cc-scope" aria-label={tx('haccp.cc.scopeLabel')}><h2>{tx('haccp.cc.scope')}</h2><p>{v.scopeNote}</p></section> : null;
}

/** HACCP-Konzept: the valid version, the one draft, and every released version (spec haccp-concept). */
export function ConceptPage({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  const BASIS = tx('haccp.cc.basis');
  useTitle(tx('haccp.cc.title'));
  const sub = useParams()['*'] ?? '';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canWrite = me.permissions.haccp === 'write';
  const q = useQuery({ queryKey: ['concept'], queryFn: () => api<ConceptOverview>('/haccp/concept') });
  const versionId = sub.startsWith('version/') ? sub.slice(8) : null;
  const old = useQuery({ queryKey: ['concept-version', versionId], enabled: !!versionId, queryFn: () => api<ConceptVersion>(`/haccp/concept/versions/${versionId}`) });
  const [error, setError] = useState<string>();

  async function startDraft(from: 'current' | 'starter' | 'empty') {
    setError(undefined);
    try {
      await api('/haccp/concept/draft', { method: 'POST', body: { from } });
      await qc.invalidateQueries({ queryKey: ['concept'] });
      navigate('/haccp-konzept/entwurf');
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : tx('haccp.common.failed'));
    }
  }

  const o = q.data;
  if (sub === 'entwurf' && o) {
    return o.draft && canWrite ? <ConceptEditor draft={o.draft} templates={o.templates} /> : <div className="page"><PageHead title={tx('haccp.cc.title')} /><p>{tx('haccp.cc.noDraft')} <Link to="/haccp-konzept">{tx('haccp.cc.toOverview')}</Link></p></div>;
  }
  if (versionId) {
    const v = old.data;
    return (
      <div className="page">
        <p className="crumbs"><Link to="/haccp-konzept">{tx('haccp.cc.title')}</Link> / {tx('haccp.cc.versionN', { n: v?.version ?? '' })}</p>
        <PageHead title={v ? tx('haccp.cc.versionN', { n: v.version }) : tx('haccp.cc.version')} intro={tx('haccp.cc.oldIntro', { basis: BASIS })} />
        {old.isError && <p className="alert alert-error">{tx('haccp.cc.noVersion')}</p>}
        {v && <><VersionHead v={v} /><Scope v={v} /><StepList steps={v.steps} /></>}
      </div>
    );
  }

  const draftAction = canWrite && o && (o.draft
    ? <Link className="btn btn-primary" to="/haccp-konzept/entwurf"><PencilLine size={18} aria-hidden />{tx('haccp.cc.editDraft')}</Link>
    : o.current || o.versions.length ? <button className="btn btn-primary" onClick={() => void startDraft('current')}><PencilLine size={18} aria-hidden />{tx('haccp.cc.change')}</button> : null);
  const released = o?.versions.filter((v) => v.status === 'released') ?? [];

  return (
    <div className="page">
      <PageHead title={tx('haccp.cc.title')} intro={tx('haccp.cc.intro', { basis: BASIS })} actions={draftAction || undefined} />
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {o?.draft && (
        <p className="cc-draft-note">
          <b>{tx('haccp.cc.draftVersion', { n: o.draft.version })}</b> {tx('haccp.cc.draftNote', { n: o.draft.steps.length, date: formatDate(o.draft.updatedAt.slice(0, 10), lang) })}
        </p>
      )}
      {o && !o.current && !released.length && !o.draft && (
        <EmptyState icon={ShieldCheck} title={tx('haccp.cc.none')} action={canWrite ? (
          <div className="actions-row">
            {o.starterAvailable && <button className="btn btn-primary" onClick={() => void startDraft('starter')}>{tx('haccp.cc.starter')}</button>}
            <button className="btn" onClick={() => void startDraft('empty')}>{tx('haccp.cc.empty')}</button>
          </div>
        ) : undefined}>
          {tx(canWrite ? 'haccp.cc.noneOwner' : 'haccp.cc.noneReader')}
        </EmptyState>
      )}
      {o && !o.current && released.length > 0 && <p className="alert alert-warn">{tx('haccp.cc.notYet', { n: released[0]!.version, date: formatDate(released[0]!.validFrom, lang) })}</p>}
      {o?.current && <><VersionHead v={o.current} /><Scope v={o.current} /><StepList steps={o.current.steps} /></>}

      {o && o.versions.length > 0 && (
        <section className="section" aria-labelledby="cc-versions">
          <h2 id="cc-versions">{tx('haccp.cc.versions')}</h2>
          <p className="meta">{tx('haccp.cc.versionsHint')}</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{tx('haccp.cc.version')}</th><th>{tx('haccp.cc.col.state')}</th><th>{tx('haccp.cc.col.valid')}</th><th>{tx('haccp.cc.col.by')}</th><th>{tx('haccp.cc.col.change')}</th><th><span className="sr-only">PDF</span></th></tr></thead>
              <tbody>
                {o.versions.map((v) => (
                  <tr key={v.id}>
                    <td>{v.status === 'released' ? <Link to={`/haccp-konzept/version/${v.id}`}>{tx('haccp.cc.versionN', { n: v.version })}</Link> : canWrite ? <Link to="/haccp-konzept/entwurf">{tx('haccp.cc.versionN', { n: v.version })}</Link> : tx('haccp.cc.versionN', { n: v.version })}</td>
                    <td>{v.status === 'draft' ? tx('haccp.cc.draft') : v.id === o.current?.id ? <b>{tx('haccp.cc.valid')}</b> : v.validFrom && v.validFrom > (o.current?.validFrom ?? '') && !v.validUntil ? tx('haccp.cc.coming') : tx('haccp.cc.replaced')}</td>
                    <td>{v.validFrom ? (v.validUntil ? `${formatDate(v.validFrom, lang)} – ${formatDate(v.validUntil, lang)}` : tx('haccp.cc.fromDate', { date: formatDate(v.validFrom, lang) })) : '–'}</td>
                    <td>{v.releasedBy ?? '–'}</td>
                    <td>{v.changeNote ?? ''}</td>
                    <td><a href={pdf(v)} target="_blank" rel="noreferrer">PDF</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
