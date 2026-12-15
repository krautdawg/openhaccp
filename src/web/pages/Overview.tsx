import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { OVERVIEW_SECTIONS, type Me, type OverviewCounts, type OverviewSection } from '../../shared/auth.ts';
import { PageHead } from '../components/PageHead.tsx';
import { api } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useFormat } from '../lib/format.ts';
import { useText, useUiLang } from '../lang/index.ts';
import { waitingRows } from '../lib/waiting.ts';
import type { Task } from '../../shared/tasks.ts';
import { TaskRow } from './Tasks.tsx';

function greeting() {
  const h = new Date().getHours();
  return h < 11 ? 'overview.greeting.morning' : h < 18 ? 'overview.greeting.day' : 'overview.greeting.evening';
}

export function Overview({ me }: { me: Me }) {
  const tx = useText();
  const { lang } = useUiLang();
  const fmt = useFormat();
  useTitle(tx('overview.title'));
  const { data: counts } = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts') });
  const rows = waitingRows(counts, lang);
  const [arranging, setArranging] = useState(false);
  const hidden = me.overviewLayout.hidden;

  const sections: Record<Exclude<OverviewSection, 'figures'>, React.ReactNode> = {
    steps: (
      <section aria-labelledby="now">
        <div className="section-line"><h2 id="now">{tx('overview.section.steps')}</h2></div>
        {!counts ? null : rows.length === 0 ? (
          <p className="waiting-empty">{tx('overview.empty')}</p>
        ) : (
          <ol className="waiting" aria-labelledby="now">
            {rows.map((r) => (
              <li key={r.key}>
                <span className="what">{r.what}</span>
                <span className="why">{r.why}</span>
                <Link className="btn" to={r.to} aria-label={`${r.action}: ${r.what}`}><span>{r.action}</span><ChevronRight size={18} aria-hidden /></Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    ),
    tasks: <MyTasks meId={me.id} />,
  };
  const order = arrange(me.overviewLayout).filter((k): k is Exclude<OverviewSection, 'figures'> => k !== 'figures' && !hidden.includes(k));
  const ledger = [
    ...(counts?.persons !== null && counts?.persons !== undefined ? [{ label: tx('overview.activePersons'), value: String(counts.persons), sub: undefined as string | undefined, to: '/personen' }] : []),
    ...(counts ? [{ label: tx('overview.openTasks'), value: String(counts.openTasks), sub: undefined as string | undefined, to: '/aufgaben' }] : []),
  ];
  const intro = `${fmt.date(new Date().toISOString(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. ${!counts ? '' : rows.length === 0 ? tx('overview.intro.none') : rows.length === 1 ? tx('overview.intro.one') : tx('overview.intro.many', { count: rows.length })}`;

  return (
    <div className="page">
      <PageHead title={tx(greeting(), { name: me.name.split(' ')[0] ?? '' })} intro={intro} actions={<button className="btn btn-ghost" aria-expanded={arranging} onClick={() => setArranging(!arranging)}>{tx('overview.arrange')}</button>} />
      {arranging && <ArrangeOverview layout={me.overviewLayout} onDone={() => setArranging(false)} />}
      <div className="cockpit">
        <div className="cockpit-main">
          {order.map((k) => <Fragment key={k}>{sections[k]}</Fragment>)}
        </div>
        {!hidden.includes('figures') && ledger.length > 0 && (
          <aside className="aside" aria-labelledby="today">
            <h2 id="today">{tx('overview.section.figures')}</h2>
            <dl className="ledger">
              {ledger.map((f) => (
                <Fragment key={f.label}>
                  <dt>{f.label}{f.sub && <small>{f.sub}</small>}</dt>
                  <dd><Link to={f.to}>{f.value}</Link></dd>
                </Fragment>
              ))}
            </dl>
          </aside>
        )}
      </div>
    </div>
  );
}

/** The saved order, with sections not yet in it (new ones) at their default place at the end. */
function arrange(layout: { order: string[] }): OverviewSection[] {
  const all = Object.keys(OVERVIEW_SECTIONS) as OverviewSection[];
  return [...layout.order.filter((k): k is OverviewSection => all.includes(k as OverviewSection)), ...all.filter((k) => !layout.order.includes(k))];
}

/** Show, hide and move the overview's sections; saved per access right away. */
function ArrangeOverview({ layout, onDone }: { layout: { order: string[]; hidden: string[] }; onDone: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const label = (k: OverviewSection) => tx(`overview.section.${k}`);
  const order = arrange(layout);
  // One save at a time, each from the layout the last one returned: quick clicks cannot undo each other.
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  async function save(next: { order: string[]; hidden: string[] }) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      qc.setQueryData(['me'], await api<Me>('/auth/me/overview', { method: 'PUT', body: next }));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const move = (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    void save({ order: next, hidden: layout.hidden });
  };
  return (
    <section className="section" aria-labelledby="arrange" style={{ marginBottom: 'var(--s-7)' }}>
      <h2 id="arrange">{tx('overview.arrange')}</h2>
      <ol className="arrange-list">
        {order.map((k, i) => (
          <li key={k}>
            <label className="check"><input type="checkbox" disabled={saving} checked={!layout.hidden.includes(k)} onChange={(e) => void save({ order, hidden: e.target.checked ? layout.hidden.filter((h) => h !== k) : [...layout.hidden, k] })} /> {label(k)}</label>
            <span className="actions-inline">
              <button className="btn btn-ghost" aria-label={tx('overview.moveUp', { name: label(k) })} disabled={saving || i === 0 || k === 'figures'} onClick={() => move(i, -1)}><ArrowUp size={16} aria-hidden /></button>
              <button className="btn btn-ghost" aria-label={tx('overview.moveDown', { name: label(k) })} disabled={saving || i === order.length - 1 || k === 'figures'} onClick={() => move(i, 1)}><ArrowDown size={16} aria-hidden /></button>
            </span>
          </li>
        ))}
      </ol>
      <div className="actions-row"><button className="btn" onClick={onDone}>{tx('overview.done')}</button></div>
    </section>
  );
}

/** Open tasks assigned to me, soonest first; hidden when there are none. */
function MyTasks({ meId }: { meId: string }) {
  const qc = useQueryClient();
  const tx = useText();
  const { data } = useQuery({ queryKey: ['tasks', 'mine'], queryFn: () => api<Task[]>('/tasks?filter=mine') });
  if (!data?.length) return null;
  return (
    <section className="section" aria-labelledby="my-tasks">
      <h2 id="my-tasks">{tx('overview.section.tasks')}</h2>
      <ul className="task-list" aria-label={tx('overview.section.tasks')}>
        {data.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} meId={meId} onChange={() => qc.invalidateQueries({ queryKey: ['tasks'] })} />)}
      </ul>
      <p className="meta" style={{ marginTop: 'var(--s-2)' }}><Link to="/aufgaben">{data.length > 5 ? tx('overview.allTasks', { count: data.length }) : tx('overview.toTasks')}</Link></p>
    </section>
  );
}
