import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Lock } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import type { LimitProfileDto, LimitProfileListItem } from '../../../../shared/haccp/plan.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api } from '../../../lib/api.ts';
import { Basis, dateDe, numText, parseNum, ProblemNote, profileLimit, useProfiles } from './common.tsx';

/** Statutory profiles carry the loosest value the law allows; they only get stricter. */
const statutory = (p: Pick<LimitProfileDto, 'loosestMin' | 'loosestMax'>) => p.loosestMin !== null || p.loosestMax !== null;
const boundText = (p: Pick<LimitProfileDto, 'loosestMin' | 'loosestMax'>) => (p.loosestMax !== null ? `höchstens ${numText(p.loosestMax)} °C` : `mindestens ${numText(p.loosestMin)} °C`);

/** Grenzwerte: the limit profiles, each with its legal basis and source, changed only as a new version with a reason. */
export function LimitsPage({ canWrite }: { canWrite: boolean }) {
  const { key } = useParams();
  const navigate = useNavigate();
  const profiles = useProfiles();
  const open = profiles.data?.find((p) => p.key === key) ?? null;
  return (
    <section aria-label="Grenzwerte">
      <p className="plan-lede">Jeder Grenzwert nennt seine Rechtsgrundlage. Werte aus Gesetz oder Stellungnahme mit fester Grenze kannst Du nur strenger stellen. Eine Änderung gilt für neue Einträge; alte Einträge behalten den Wert, mit dem sie gemessen wurden.</p>
      <ul className="plan-list" aria-label="Grenzwertprofile">
        {profiles.data?.map((p) => (
          <li key={p.key}>
            <Link to={`/plan/grenzwerte/${p.key}`}>
              <span className="plan-row-main">
                <span className="plan-row-title">{p.label}</span>
                <span className="plan-row-meta">{p.basis}</span>
                {statutory(p) && <span className="plan-row-meta plan-lock"><Lock size={14} aria-hidden />nur strenger</span>}
              </span>
              <span className="plan-row-limit"><span className="plan-limit">{profileLimit(p)}</span>{p.versions > 1 && <span className="plan-row-meta">Version {p.version}</span>}</span>
              <ChevronRight size={20} aria-hidden className="plan-chev" />
            </Link>
          </li>
        ))}
      </ul>
      <Sheet title={open?.label ?? 'Grenzwert'} open={!!open} onClose={() => navigate('/plan/grenzwerte')}>
        {open && <ProfileSheet key={`${open.key}-${open.version}`} p={open} canWrite={canWrite} />}
      </Sheet>
    </section>
  );
}

function ProfileSheet({ p, canWrite }: { p: LimitProfileListItem; canWrite: boolean }) {
  const qc = useQueryClient();
  const versions = useQuery({ queryKey: ['plan', 'profile-versions', p.key, p.version], queryFn: () => api<LimitProfileDto[]>(`/plan/limit-profiles/${p.key}/versions`) });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  async function change(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await api(`/plan/limit-profiles/${p.key}/versions`, { method: 'POST', body: { min: parseNum(String(f.get('min'))) ?? null, max: parseNum(String(f.get('max'))) ?? null, reason: f.get('reason') } });
      await qc.invalidateQueries({ queryKey: ['plan'] });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="sheet-section">
        <p className="plan-limit plan-limit-big">{profileLimit(p)}</p>
        <p><Basis basis={p.basis} sourceUrl={p.sourceUrl} /></p>
        {statutory(p) && <p className="plan-lock"><Lock size={16} aria-hidden />Nach der Grundlage nicht lockerer als {boundText(p)}.</p>}
      </div>
      {canWrite && (
        <form className="sheet-section plan-form" onSubmit={change} noValidate>
          <h3>Grenzwert ändern</h3>
          <ProblemNote error={error} labels={{ min: 'Mindestwert', max: 'Höchstwert', reason: 'Begründung' }} />
          <div className="form-row">
            <Field label="Mindestens (°C)" name="min" inputMode="decimal" defaultValue={numText(p.min)} />
            <Field label="Höchstens (°C)" name="max" inputMode="decimal" defaultValue={numText(p.max)} />
          </div>
          <div className="field">
            <label htmlFor="lp-reason">Begründung</label>
            <textarea id="lp-reason" name="reason" className="textarea" required minLength={3} maxLength={500} placeholder="z. B. Speisen gehen direkt nach dem Garen raus" />
            <span className="hint">Steht im Protokoll und im Kontroll-PDF.</span>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>Als neue Version speichern</button>
        </form>
      )}
      <div className="sheet-section">
        <h3>Versionen</h3>
        <ol className="plan-versions">
          {versions.data?.map((v) => (
            <li key={v.id}>
              <span className="plan-row-title">Version {v.version}: {profileLimit(v)}</span>
              <span className="plan-row-meta">{dateDe(v.createdAt)}{v.changeReason ? ` · ${v.changeReason}` : ' · Vorgabe'}</span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
