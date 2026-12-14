import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Me } from '../../shared/auth.ts';
import { SPHERE_LABEL, SPHERES } from '../../shared/ledger.ts';
import { api } from '../lib/api.ts';

export interface Revenue { accountId: string | null; sphere: (typeof SPHERES)[number] | null; costCenterId: string | null }
interface Account { id: string; number: string; name: string; kind: string; retired: boolean; hidden: boolean }

/** Accounts and cost centres need ledger read rights; without them the fields stay hidden and the defaults apply. */
export function useRevenueOptions(me: Me) {
  const enabled = !!me.permissions.ledger && me.permissions.ledger !== 'none';
  const accounts = useQuery({ queryKey: ['ledger-accounts'], queryFn: () => api<Account[]>('/ledger/accounts'), enabled, retry: false });
  const centres = useQuery({ queryKey: ['cost-centers'], queryFn: () => api<{ id: string; code: string; name: string }[]>('/ledger/cost-centers'), enabled, retry: false });
  if (!accounts.data) return null;
  return { income: accounts.data.filter((a) => a.kind === 'income' && !a.retired), all: accounts.data, centres: centres.data ?? [] };
}

/**
 * Revenue account, sphere and cost centre as three selects. Uncontrolled with `name`s for forms; with `onChange`
 * each change is reported at once (edit in place). "Standard" leaves it to the booking settings.
 */
export function RevenueFields({ me, value, onChange, defaultLabel }: { me: Me; value?: Partial<Revenue>; onChange?: (patch: Partial<Revenue>) => void; defaultLabel: string }) {
  const id = useId();
  const opts = useRevenueOptions(me);
  if (!opts) return null;
  const props = (key: keyof Revenue) => (onChange
    ? { value: value?.[key] ?? '', onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange({ [key]: e.target.value || null }) }
    : { name: key, defaultValue: value?.[key] ?? '' });
  return (
    <div className="form-row revenue-fields">
      <div className="field">
        <label htmlFor={`${id}-a`}>Erlöskonto</label>
        <select id={`${id}-a`} className="select" style={{ width: '100%' }} {...props('accountId')}>
          <option value="">{defaultLabel}</option>
          {opts.income.map((a) => <option key={a.id} value={a.id}>{a.number} {a.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-s`}>Sphäre</label>
        <select id={`${id}-s`} className="select" style={{ width: '100%' }} {...props('sphere')}>
          <option value="">wie das Konto</option>
          {SPHERES.map((s) => <option key={s} value={s}>{SPHERE_LABEL[s]}</option>)}
        </select>
      </div>
      {opts.centres.length > 0 && (
        <div className="field">
          <label htmlFor={`${id}-c`}>Kostenstelle</label>
          <select id={`${id}-c`} className="select" style={{ width: '100%' }} {...props('costCenterId')}>
            <option value="">keine</option>
            {opts.centres.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

/** "4100 Mitgliedsbeiträge · Zweckbetrieb · KURS" for read-only display. */
export function revenueText(r: Revenue, opts: ReturnType<typeof useRevenueOptions>, fallback: string) {
  const acc = r.accountId ? opts?.all.find((a) => a.id === r.accountId) : undefined;
  const cc = r.costCenterId ? opts?.centres.find((c) => c.id === r.costCenterId) : undefined;
  return [acc ? `${acc.number} ${acc.name}` : fallback, r.sphere && SPHERE_LABEL[r.sphere], cc && `Kostenstelle ${cc.code}`].filter(Boolean).join(' · ');
}
