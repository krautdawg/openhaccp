import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Lock } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { basisText } from '../../../../shared/haccp/format.ts';
import type { LimitProfileDto, LimitProfileListItem } from '../../../../shared/haccp/plan.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { api } from '../../../lib/api.ts';
import { Basis, dateDe, numText, parseNum, ProblemNote, profileLimit, useProfiles } from './common.tsx';
import { useText, useUiLang } from '../../../lang/index.ts';
import type { Tx } from '../../../lang/index.ts';
import type { UiLang } from '../../../../shared/lang.ts';

/** Statutory profiles carry the loosest value the law allows; they only get stricter. */
const statutory = (p: Pick<LimitProfileDto, 'loosestMin' | 'loosestMax'>) => p.loosestMin !== null || p.loosestMax !== null;
const boundText = (p: Pick<LimitProfileDto, 'loosestMin' | 'loosestMax'>, tx: Tx, lang: UiLang) => (p.loosestMax !== null ? tx('haccp.common.max', { value: `${numText(p.loosestMax, lang)} °C` }) : tx('haccp.common.min', { value: `${numText(p.loosestMin, lang)} °C` }));

/** Grenzwerte: the limit profiles, each with its legal basis and source, changed only as a new version with a reason. */
export function LimitsPage({ canWrite }: { canWrite: boolean }) {
  const tx = useText();
  const { lang } = useUiLang();
  const { key } = useParams();
  const navigate = useNavigate();
  const profiles = useProfiles();
  const open = profiles.data?.find((p) => p.key === key) ?? null;
  return (
    <section aria-label={tx('haccp.limits.label')}>
      <p className="plan-lede">{tx('haccp.limits.lede')}</p>
      <ul className="plan-list" aria-label={tx('haccp.limits.list')}>
        {profiles.data?.map((p) => (
          <li key={p.key}>
            <Link to={`/plan/grenzwerte/${p.key}`}>
              <span className="plan-row-main">
                <span className="plan-row-title">{p.label}</span>
                <span className="plan-row-meta">{basisText(p.basis, lang)}</span>
                {statutory(p) && <span className="plan-row-meta plan-lock"><Lock size={14} aria-hidden />{tx('haccp.limits.stricterOnly')}</span>}
              </span>
              <span className="plan-row-limit"><span className="plan-limit">{profileLimit(p, lang)}</span>{p.versions > 1 && <span className="plan-row-meta">{tx('haccp.common.version', { n: p.version })}</span>}</span>
              <ChevronRight size={20} aria-hidden className="plan-chev" />
            </Link>
          </li>
        ))}
      </ul>
      <Sheet title={open?.label ?? tx('haccp.limits.sheet')} open={!!open} onClose={() => navigate('/plan/grenzwerte')}>
        {open && <ProfileSheet key={`${open.key}-${open.version}`} p={open} canWrite={canWrite} />}
      </Sheet>
    </section>
  );
}

function ProfileSheet({ p, canWrite }: { p: LimitProfileListItem; canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const { lang } = useUiLang();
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
        <p className="plan-limit plan-limit-big">{profileLimit(p, lang)}</p>
        <p><Basis basis={p.basis} sourceUrl={p.sourceUrl} /></p>
        {statutory(p) && <p className="plan-lock"><Lock size={16} aria-hidden />{tx('haccp.limits.bound', { bound: boundText(p, tx, lang) })}</p>}
      </div>
      {canWrite && (
        <form className="sheet-section plan-form" onSubmit={change} noValidate>
          <h3>{tx('haccp.limits.change')}</h3>
          <ProblemNote error={error} labels={{ min: tx('haccp.limits.minValue'), max: tx('haccp.limits.maxValue'), reason: tx('haccp.common.reason') }} />
          <div className="form-row">
            <Field label={tx('haccp.limits.minC')} name="min" inputMode="decimal" defaultValue={numText(p.min, lang)} />
            <Field label={tx('haccp.limits.maxC')} name="max" inputMode="decimal" defaultValue={numText(p.max, lang)} />
          </div>
          <div className="field">
            <label htmlFor="lp-reason">{tx('haccp.common.reason')}</label>
            <textarea id="lp-reason" name="reason" className="textarea" required minLength={3} maxLength={500} placeholder={tx('haccp.limits.reasonPh')} />
            <span className="hint">{tx('haccp.limits.reasonHint')}</span>
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>{tx('haccp.limits.saveVersion')}</button>
        </form>
      )}
      <div className="sheet-section">
        <h3>{tx('haccp.limits.versions')}</h3>
        <ol className="plan-versions">
          {versions.data?.map((v) => (
            <li key={v.id}>
              <span className="plan-row-title">{tx('haccp.limits.versionLine', { n: v.version, limit: profileLimit(v, lang) })}</span>
              <span className="plan-row-meta">{dateDe(v.createdAt, lang)} · {v.changeReason ?? tx('haccp.limits.default')}</span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
