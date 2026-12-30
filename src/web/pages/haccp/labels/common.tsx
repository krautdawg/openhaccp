import { useEffect, useId, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { parseMarks, plainText, type LabelIngredient, type Nutrient } from '../../../../shared/labels/ingredient.ts';
import type { FoodLabel, LabelStatus } from '../../../../shared/labels/label.ts';
import type { Calculation } from '../../../../shared/labels/recipe.ts';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import type { CheckStatus } from '../../../components/kit/status.ts';
import { text, useText, useUiLang, type TextKey } from '../../../lang/index.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { api, ApiError } from '../../../lib/api.ts';

/** Server messages explain highlights in the form the API stores; people here select words, so the brackets go. */
export const readable = plainText;

export function errorText(err: unknown, lang: UiLang): string {
  if (!(err instanceof ApiError)) return text(lang, 'haccp.common.failed');
  const { title, detail, errors } = err.problem;
  const used = (err.problem as { usedIn?: { name?: string; productName?: string }[] }).usedIn;
  return readable([title, detail, ...(errors ?? []).map((e) => e.message), used && `${text(lang, 'haccp.lab.usedIn')}: ${used.map((u) => u.name ?? u.productName).join(', ')}.`].filter(Boolean).join(' '));
}

export function ErrorNote({ error }: { error: unknown }) {
  const { lang } = useUiLang();
  return error ? <div className="alert alert-error" role="alert">{errorText(error, lang)}</div> : null;
}
export const FieldError = ({ id, children }: { id?: string; children?: string }) => (children ? <span id={id} className="error" role="alert">{readable(children)}</span> : null);

export const Marks = ({ text: t }: { text: string }) => <>{parseMarks(t).map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : r.text))}</>;

/** Brings a field into view and puts the cursor there; a group takes its first control. */
export function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  el.scrollIntoView({ block: 'center' });
  const target = el.matches('input,select,textarea,button,a') ? el : (el.querySelector<HTMLElement>('input,select,textarea,button,a') ?? el);
  target.focus({ preventScroll: true });
}
/** `#field` in the address jumps once the page has its data. */
export function useHashJump(ready: boolean) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    const t = setTimeout(() => jumpTo(decodeURIComponent(hash.slice(1))), 50);
    return () => clearTimeout(t);
  }, [ready, hash, key]);
}
/** The browser asks before a tab with unsaved entries closes. */
export function useUnsaved(dirty: boolean) {
  const tx = useText();
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    // Links inside the app never reach beforeunload; the capture phase comes before the router's own click handler.
    const ask = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey || a.pathname === location.pathname) return;
      if (!window.confirm(tx('haccp.lab.leaveConfirm'))) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', stay);
    document.addEventListener('click', ask, true);
    return () => { window.removeEventListener('beforeunload', stay); document.removeEventListener('click', ask, true); };
  }, [dirty, tx]);
}

export const useIngredients = () => useQuery({ queryKey: ['lab', 'ingredients', '', false], queryFn: () => api<LabelIngredient[]>('/labels/ingredients?archived=false') });

const STATUS: Record<LabelStatus, [CheckStatus, TextKey]> = {
  draft: ['open', 'haccp.lab.status.draft'],
  released: ['done', 'haccp.lab.status.released'],
  changed: ['open', 'haccp.lab.status.changed'],
  outdated: ['overdue', 'haccp.lab.status.outdated'],
  withdrawn: ['open', 'haccp.lab.status.withdrawn'],
};
export function LabelPill({ label }: { label: Pick<FoodLabel, 'status' | 'archivedAt'> }) {
  const tx = useText();
  if (label.archivedAt) return <StatusPill status="open" label={tx('haccp.lab.archived')} />;
  const [status, key] = STATUS[label.status];
  return <StatusPill status={status} label={tx(key)} />;
}

export function Back({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="lab-back" to={to}><ArrowLeft size={18} aria-hidden /> {children}</Link>;
}

/** A labelled control that is no plain input: hint and error are linked with it. */
export function Control({ id, label, hint, error, children }: { id: string; label: ReactNode; hint?: ReactNode; error?: string; children: (p: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': true | undefined }) => ReactNode }) {
  const own = useId();
  const by = [hint && `${own}-h`, error && `${own}-e`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': by, 'aria-invalid': error ? true : undefined })}
      {hint && <span id={`${own}-h`} className="hint">{hint}</span>}
      <FieldError id={`${own}-e`}>{error}</FieldError>
    </div>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="btn btn-ghost lab-icon" aria-label={label} title={label} onClick={onClick}><Trash2 size={20} aria-hidden /></button>;
}

/** The figures of the table, and the nutrients each one is made of. */
export const FIGURES = [
  { key: 'energy', of: ['fat', 'carbs', 'protein', 'fibre', 'polyols', 'alcohol', 'acids'] },
  { key: 'fat', of: ['fat'] },
  { key: 'saturates', of: ['saturates'], sub: true },
  { key: 'carbs', of: ['carbs'] },
  { key: 'sugars', of: ['sugars'], sub: true },
  { key: 'fibre', of: ['fibre'] },
  { key: 'protein', of: ['protein'] },
  { key: 'salt', of: ['salt'] },
] as const satisfies readonly { key: string; of: readonly Nutrient[]; sub?: boolean }[];
export type Figure = (typeof FIGURES)[number]['key'];
const MAIN: readonly Nutrient[] = ['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt'];
/** Ingredients without a value for this figure. A figure with such a gap is not shown as a number: it would be too low. */
export function missingIn(c: Calculation, figure: Figure): string[] {
  const of: readonly Nutrient[] = FIGURES.find((f) => f.key === figure)!.of;
  return [...new Set(c.gaps.filter((g) => g.state === 'missing' && of.includes(g.nutrient) && (figure !== 'energy' || MAIN.includes(g.nutrient))).map((g) => g.name))];
}
