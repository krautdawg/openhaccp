import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, PencilLine, ShieldCheck } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { formatDate } from '../../../../shared/dates.ts';
import type { ConceptOverview, ConceptStepOut, ConceptVersion } from '../../../../shared/haccp/concept.ts';
import { CLASSIFICATION, HAZARD_KIND } from '../../../../shared/haccp/labels.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ConceptEditor } from './Editor.tsx';
import './concept.css';

const BASIS = 'VO (EG) 852/2004 Art. 5 Abs. 1 und 2';

/** One step as the inspector reads it: number, step, class, then the facts in a fixed order. */
export function StepList({ steps }: { steps: ConceptStepOut[] }) {
  return (
    <ol className="cc-steps">
      {steps.map((s, i) => (
        <li key={s.id}>
          <div className="cc-step-head">
            <span className="cc-num" aria-hidden>{i + 1}</span>
            <h3>{s.processStep}</h3>
            <span className="cc-class" data-c={s.classification} title={CLASSIFICATION[s.classification]}>{s.classification}<span className="sr-only">: {CLASSIFICATION[s.classification]}</span></span>
          </div>
          <dl className="cc-facts">
            <dt>Gefahr</dt><dd>{s.hazard} <span className="meta">({HAZARD_KIND[s.hazardKind]})</span></dd>
            <dt>Lenkung</dt><dd>{s.controlMeasure}</dd>
            {s.criticalLimit && <><dt>Grenzwert</dt><dd><b>{s.criticalLimit}</b></dd></>}
            {s.monitoring && <><dt>Überwachung</dt><dd>{s.monitoring}{s.templateId && <> · <Link to={`/protokoll?templateId=${s.templateId}`}>Protokoll „{s.templateName}“</Link></>}</dd></>}
            {!s.monitoring && s.templateId && <><dt>Protokoll</dt><dd><Link to={`/protokoll?templateId=${s.templateId}`}>{s.templateName}</Link></dd></>}
            {s.correctiveAction && <><dt>Korrektur</dt><dd>{s.correctiveAction}</dd></>}
            {s.verification && <><dt>Verifizierung</dt><dd>{s.verification}</dd></>}
            {s.responsible && <><dt>Verantwortlich</dt><dd>{s.responsible}</dd></>}
          </dl>
        </li>
      ))}
    </ol>
  );
}

const pdf = (v: { id: string }) => `/api/v1/haccp/concept/versions/${v.id}/pdf`;

function VersionHead({ v }: { v: ConceptVersion }) {
  return (
    <div className="cc-band">
      <div>
        <p className="cc-band-title">Version {v.version} · {v.status === 'released' ? `gültig ab ${formatDate(v.validFrom)}` : 'Entwurf'}</p>
        {v.releasedAt && <p className="meta">Freigegeben am {formatDate(v.releasedAt.slice(0, 10))}{v.releasedBy && ` von ${v.releasedBy}`}{v.changeNote && ` · ${v.changeNote}`}</p>}
      </div>
      <a className="btn" href={pdf(v)} target="_blank" rel="noreferrer"><FileText size={18} aria-hidden />PDF</a>
    </div>
  );
}

function Scope({ v }: { v: ConceptVersion }) {
  return v.scopeNote ? <section className="cc-scope" aria-label="Betriebsbeschreibung"><h2>Betrieb und Abläufe</h2><p>{v.scopeNote}</p></section> : null;
}

/** HACCP-Konzept: the valid version, the one draft, and every released version (spec haccp-concept). */
export function ConceptPage({ me }: { me: Me }) {
  useTitle('HACCP-Konzept');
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
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'Das hat nicht geklappt.');
    }
  }

  const o = q.data;
  if (sub === 'entwurf' && o) {
    return o.draft && canWrite ? <ConceptEditor draft={o.draft} templates={o.templates} /> : <div className="page"><PageHead title="HACCP-Konzept" /><p>Es gibt keinen Entwurf. <Link to="/haccp-konzept">Zur Übersicht</Link></p></div>;
  }
  if (versionId) {
    const v = old.data;
    return (
      <div className="page">
        <p className="crumbs"><Link to="/haccp-konzept">HACCP-Konzept</Link> / Version {v?.version}</p>
        <PageHead title={v ? `Version ${v.version}` : 'Version'} intro={`Frühere Fassung, unverändert gespeichert. Grundlage: ${BASIS}.`} />
        {old.isError && <p className="alert alert-error">Diese Version gibt es nicht.</p>}
        {v && <><VersionHead v={v} /><Scope v={v} /><StepList steps={v.steps} /></>}
      </div>
    );
  }

  const draftAction = canWrite && o && (o.draft
    ? <Link className="btn btn-primary" to="/haccp-konzept/entwurf"><PencilLine size={18} aria-hidden />Entwurf bearbeiten</Link>
    : o.current || o.versions.length ? <button className="btn btn-primary" onClick={() => void startDraft('current')}><PencilLine size={18} aria-hidden />Konzept ändern</button> : null);
  const released = o?.versions.filter((v) => v.status === 'released') ?? [];

  return (
    <div className="page">
      <PageHead title="HACCP-Konzept" intro={`Die Schritte Deines Betriebs vom Wareneingang bis zur Ausgabe: wo Gefahren liegen und wie Du sie beherrschst. Grundlage: ${BASIS}.`} actions={draftAction || undefined} />
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {o?.draft && (
        <p className="cc-draft-note">
          <b>Entwurf Version {o.draft.version}</b> mit {o.draft.steps.length} Schritten, zuletzt gespeichert {formatDate(o.draft.updatedAt.slice(0, 10))}. Er gilt erst nach der Freigabe.
        </p>
      )}
      {o && !o.current && !released.length && !o.draft && (
        <EmptyState icon={ShieldCheck} title="Noch kein HACCP-Konzept" action={canWrite ? (
          <div className="actions-row">
            {o.starterAvailable && <button className="btn btn-primary" onClick={() => void startDraft('starter')}>Mit Startvorlage beginnen</button>}
            <button className="btn" onClick={() => void startDraft('empty')}>Leer beginnen</button>
          </div>
        ) : undefined}>
          {canWrite ? 'Die Startvorlage für Deine Betriebsart bringt die typischen Schritte mit. Du passt sie an und gibst sie frei.' : 'Die Inhaber:in oder Küchenleitung legt das Konzept an.'}
        </EmptyState>
      )}
      {o && !o.current && released.length > 0 && <p className="alert alert-warn">Version {released[0]!.version} gilt erst ab {formatDate(released[0]!.validFrom)}.</p>}
      {o?.current && <><VersionHead v={o.current} /><Scope v={o.current} /><StepList steps={o.current.steps} /></>}

      {o && o.versions.length > 0 && (
        <section className="section" aria-labelledby="cc-versions">
          <h2 id="cc-versions">Versionen</h2>
          <p className="meta">Freigegebene Versionen bleiben unverändert gespeichert und abrufbar.</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Version</th><th>Stand</th><th>Gültig</th><th>Freigegeben von</th><th>Änderung</th><th><span className="sr-only">PDF</span></th></tr></thead>
              <tbody>
                {o.versions.map((v) => (
                  <tr key={v.id}>
                    <td>{v.status === 'released' ? <Link to={`/haccp-konzept/version/${v.id}`}>Version {v.version}</Link> : canWrite ? <Link to="/haccp-konzept/entwurf">Version {v.version}</Link> : `Version ${v.version}`}</td>
                    <td>{v.status === 'draft' ? 'Entwurf' : v.id === o.current?.id ? <b>Gültig</b> : v.validFrom && v.validFrom > (o.current?.validFrom ?? '') && !v.validUntil ? 'Kommt' : 'Abgelöst'}</td>
                    <td>{v.validFrom ? (v.validUntil ? `${formatDate(v.validFrom)} – ${formatDate(v.validUntil)}` : `ab ${formatDate(v.validFrom)}`) : '–'}</td>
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
