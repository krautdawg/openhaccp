import { useEffect, useId, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Thermometer } from 'lucide-react';
import type { z } from 'zod';
import { basisText, formatTemp, limitText } from '../../../../shared/haccp/format.ts';
import { appPath } from '../../../../shared/appBase.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { useText, useUiLang, type Tx } from '../../../lang/index.ts';
import type { series } from '../../../../shared/haccp/record.ts';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { api } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { dateTimeOf } from './entry.tsx';

type Series = z.infer<typeof series>;
type Point = Series['points'][number];

const RANGES = [7, 30, 92] as const;
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const shortDate = (t: number, lang: UiLang) => new Date(t).toLocaleDateString(lang === 'en' ? 'en-GB' : 'de-DE', { day: '2-digit', month: '2-digit' });
const pointText = (p: Point, tx: Tx, lang: UiLang) => `${dateTimeOf(p.at, lang)}: ${formatTemp(p.value, lang)}, ${tx(p.ok ? 'haccp.chart.ok' : 'haccp.chart.deviation')}${p.sensor ? ` ${tx('haccp.chart.sensorSuffix')}` : ''}${p.late ? `, ${tx('haccp.chart.lateSuffix')}` : ''}`;

/** Width of an element, followed on resize (the SVG draws in real pixels so text never stretches). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/**
 * Verlauf: the temperatures of one unit over 7, 30 or 92 days (spec check-record, "Temperaturverlauf je Gerät").
 * Measurements as dots, deviations as red triangles with their value, sensor readings as a thin line, the limit as a
 * band, missed checks and closed days as marked gaps. The same data as a table one tap away.
 */
export function TemperatureChart({ units, onOpen }: { units?: { id: string; name: string }[]; onOpen: (entryId: string) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const [params, setParams] = useSearchParams();
  const ids = { unit: useId(), table: useId() };
  const unitId = params.get('geraet') || units?.[0]?.id || '';
  const days = RANGES.find((r) => String(r) === params.get('tage')) ?? 30;
  const to = todayLocal();
  const from = shift(to, -(days - 1));
  const [asTable, setAsTable] = useState(false);
  const set = (k: string, v: string) => setParams((p) => { p.set(k, v); return p; }, { replace: true });

  const q = useQuery({
    queryKey: ['record-series', unitId, from, to],
    queryFn: () => api<Series>(`/record/series?${new URLSearchParams({ equipmentId: unitId, from, to })}`),
    enabled: !!unitId,
    placeholderData: keepPreviousData,
  });

  if (units && units.length === 0)
    return (
      <EmptyState icon={Thermometer} title={tx('haccp.chart.emptyUnits')}>
        {tx('haccp.chart.emptyUnitsHint')}
      </EmptyState>
    );

  const s = q.data;
  const deviations = s?.points.filter((p) => !p.ok).length ?? 0;
  const missed = s?.gaps.filter((g) => g.reason === 'missed').length ?? 0;
  const closed = s?.gaps.filter((g) => g.reason === 'closed').length ?? 0;

  return (
    <section className="chart" aria-labelledby={`${ids.unit}-h`}>
      <div className="chart-controls">
        <div className="field">
          <label htmlFor={ids.unit}>{tx('haccp.rec.unit')}</label>
          <select id={ids.unit} className="select" value={unitId} onChange={(e) => set('geraet', e.target.value)}>
            {units?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div className="segmented" role="group" aria-label={tx('haccp.cov.period')}>
          {RANGES.map((r) => <button key={r} aria-pressed={days === r} onClick={() => set('tage', String(r))}>{tx('haccp.chart.days', { n: r })}</button>)}
        </div>
      </div>

      {q.isError ? (
        <div className="alert alert-error" role="alert">{tx('haccp.chart.loadFailed')}</div>
      ) : !s ? (
        <div className="skeleton" style={{ height: 280 }} aria-busy="true" aria-label={tx('haccp.rec.loading')} />
      ) : (
        <>
          <div className="chart-head">
            <h2 id={`${ids.unit}-h`}>{s.equipmentName}</h2>
            {s.limit && (s.limit.min !== null || s.limit.max !== null) && (
              <p className="chart-limit">
                {tx('haccp.chart.limit', { limit: limitText({ min: s.limit.min, max: s.limit.max, unit: '°C' }, lang) })}
                {s.limit.basis && <small>{tx('haccp.chart.basis', { basis: basisText(s.limit.basis, lang) })}</small>}
              </p>
            )}
            <p className="chart-sum" role="status">
              {s.points.length === 1 ? tx('haccp.chart.measure1') : tx('haccp.chart.measureN', { n: s.points.length })} · {deviations === 1 ? tx('haccp.chart.dev1') : tx('haccp.chart.devN', { n: deviations })}
              {missed > 0 && ` · ${tx('haccp.chart.missedN', { n: missed })}`}
              {closed > 0 && ` · ${closed === 1 ? tx('haccp.chart.closed1') : tx('haccp.chart.closedN', { n: closed })}`}
            </p>
          </div>
          {s.points.length === 0 && s.readings.length === 0 ? (
            <EmptyState icon={Thermometer} title={tx('haccp.chart.emptyRange')}>{tx('haccp.chart.emptyRangeHint')}</EmptyState>
          ) : (
            <Plot s={s} from={from} to={to} onOpen={onOpen} />
          )}
          <button type="button" className="btn chart-table-toggle" aria-expanded={asTable} aria-controls={ids.table} onClick={() => setAsTable((v) => !v)}>
            {tx(asTable ? 'haccp.chart.hideTable' : 'haccp.chart.showTable')}
          </button>
          {asTable && <Table id={ids.table} s={s} onOpen={onOpen} />}
        </>
      )}
    </section>
  );
}

const M = { top: 28, right: 16, bottom: 30, left: 48 };

function Plot({ s, from, to, onOpen }: { s: Series; from: string; to: string; onOpen: (id: string) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const hatch = useId();
  const height = width < 560 ? 240 : 300;
  const t0 = new Date(`${from}T00:00:00`).getTime();
  const t1 = new Date(`${to}T00:00:00`).getTime() + 86_400_000;
  const values = [...s.points.map((p) => p.value), ...s.readings.map((r) => r.value), s.limit?.min, s.limit?.max].filter((v): v is number => typeof v === 'number');
  const lo = Math.floor(Math.min(...values) - 2);
  const hi = Math.ceil(Math.max(...values) + 2);
  const iw = Math.max(width - M.left - M.right, 1);
  const ih = height - M.top - M.bottom;
  const x = (t: number) => M.left + ((t - t0) / (t1 - t0)) * iw;
  const y = (v: number) => M.top + (1 - (v - lo) / (hi - lo)) * ih;
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const yTicks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yTicks.push(v);
  const dayCount = Math.round((t1 - t0) / 86_400_000);
  const every = Math.max(1, Math.ceil(dayCount / Math.max(2, Math.floor(iw / 64))));
  const xTicks: number[] = [];
  for (let i = 0; i < dayCount; i += every) xTicks.push(t0 + i * 86_400_000);

  // Sensor line, broken where two buckets are more than an hour apart.
  let path = '';
  let prev = 0;
  for (const r of s.readings) {
    const t = Date.parse(r.at);
    path += `${path && t - prev <= 3_600_000 ? 'L' : 'M'}${x(t).toFixed(1)},${y(r.value).toFixed(1)}`;
    prev = t;
  }
  const bandTop = s.limit?.max !== null && s.limit?.max !== undefined ? y(s.limit.max) : M.top;
  const bandBottom = s.limit?.min !== null && s.limit?.min !== undefined ? y(s.limit.min) : M.top + ih;
  const hp = hover === null ? null : s.points[hover];

  return (
    <div className="chart-plot" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={tx('haccp.chart.aria', { name: s.equipmentName, n: s.points.length })}>
          <defs>
            <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" className="chart-hatch" />
            </pattern>
          </defs>
          {s.limit && <rect className="chart-band" x={M.left} width={iw} y={bandTop} height={Math.max(bandBottom - bandTop, 0)} />}
          {yTicks.map((v) => (
            <g key={v}>
              <line className="chart-grid" x1={M.left} x2={M.left + iw} y1={y(v)} y2={y(v)} />
              <text className="chart-axis" x={M.left - 6} y={y(v)} dy="0.32em" textAnchor="end">{v.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE').replace('-', '−')}</text>
            </g>
          ))}
          <text className="chart-axis" x={M.left - 6} y={12} textAnchor="end">°C</text>
          {s.gaps.map((g, i) => {
            const gx = Math.max(x(Date.parse(g.from)), M.left);
            const gw = Math.max(Math.min(x(Date.parse(g.to)), M.left + iw) - gx, 3);
            return <rect key={i} x={gx} y={M.top} width={gw} height={ih} className={g.reason === 'closed' ? 'chart-closed' : undefined} fill={g.reason === 'missed' ? `url(#${hatch})` : undefined}><title>{g.reason === 'closed' ? tx('haccp.chart.closedDay') : tx('haccp.chart.missedAt', { at: dateTimeOf(g.from, lang) })}</title></rect>;
          })}
          {s.limit?.max !== null && s.limit?.max !== undefined && <line className="chart-limit-line" x1={M.left} x2={M.left + iw} y1={y(s.limit.max)} y2={y(s.limit.max)} />}
          {s.limit?.min !== null && s.limit?.min !== undefined && <line className="chart-limit-line" x1={M.left} x2={M.left + iw} y1={y(s.limit.min)} y2={y(s.limit.min)} />}
          {xTicks.map((t) => <text key={t} className="chart-axis" x={x(t + 43_200_000)} y={height - 8} textAnchor="middle">{shortDate(t, lang)}</text>)}
          {path && <path className="chart-sensor" d={path} />}
          {s.points.map((p, i) => {
            const px = x(Date.parse(p.at));
            const py = y(p.value);
            return (
              <a
                key={p.entryId ?? i}
                href={p.entryId ? appPath(`/protokoll/${p.entryId}`) : undefined}
                aria-label={pointText(p, tx, lang)}
                onClick={(e) => { e.preventDefault(); if (p.entryId) onOpen(p.entryId); }}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              >
                <circle cx={px} cy={py} r={12} className="chart-hit" />
                {p.ok ? (
                  <circle cx={px} cy={py} r={hover === i ? 6 : 4.5} className="chart-dot" />
                ) : (
                  <>
                    <path d={`M${px},${py - 7}L${px + 7},${py + 5}L${px - 7},${py + 5}Z`} className="chart-dev" />
                    <text className="chart-dev-label" x={px + 9} y={py - 4}>{formatTemp(p.value, lang)}</text>
                  </>
                )}
              </a>
            );
          })}
        </svg>
      )}
      {hp && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(Date.parse(hp.at)), 90), width - 90), top: y(hp.value) - 12 }} aria-hidden>
          <strong>{formatTemp(hp.value, lang)}</strong>
          <span>{dateTimeOf(hp.at, lang)}</span>
          <span>{tx(hp.ok ? 'haccp.chart.okCap' : 'haccp.es.deviation')}{hp.sensor ? ` · ${tx('haccp.chart.sensor')}` : ''}{hp.late ? ` · ${tx('haccp.chart.lateSuffix')}` : ''}</span>
        </div>
      )}
      <ul className="chart-legend" aria-label={tx('haccp.chart.legend')}>
        <li><svg width="16" height="16" aria-hidden><circle cx="8" cy="8" r="4.5" className="chart-dot" /></svg>{tx('haccp.chart.reading')}</li>
        <li><svg width="16" height="16" aria-hidden><path d="M8,2L15,14L1,14Z" className="chart-dev" /></svg>{tx('haccp.es.deviation')}</li>
        {s.readings.length > 0 && <li><svg width="20" height="16" aria-hidden><line x1="1" x2="19" y1="8" y2="8" className="chart-sensor" /></svg>{tx('haccp.chart.sensorAvg')}</li>}
        {s.limit && <li><svg width="16" height="16" aria-hidden><rect width="16" height="16" className="chart-band" /><line x1="0" x2="16" y1="1" y2="1" className="chart-limit-line" /></svg>{tx('haccp.chart.band')}</li>}
        <li><svg width="16" height="16" aria-hidden><rect width="16" height="16" fill={`url(#${hatch})`} className="chart-swatch" /></svg>{tx('haccp.chart.missed')}</li>
        <li><svg width="16" height="16" aria-hidden><rect width="16" height="16" className="chart-closed" /></svg>{tx('haccp.chart.closedDay')}</li>
      </ul>
    </div>
  );
}

function Table({ id, s, onOpen }: { id: string; s: Series; onOpen: (id: string) => void }) {
  const tx = useText();
  const { lang } = useUiLang();
  const rows = [
    ...s.points.map((p) => ({ at: p.at, p })),
    ...s.gaps.map((g) => ({ at: g.from, g })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <div className="table-wrap chart-table" id={id}>
      <table className="table">
        <caption className="sr-only">{tx('haccp.chart.caption', { name: s.equipmentName })}</caption>
        <thead><tr><th scope="col">{tx('haccp.chart.time')}</th><th scope="col">{tx('haccp.chart.value')}</th><th scope="col">{tx('haccp.chart.result')}</th><th scope="col">{tx('haccp.chart.source')}</th></tr></thead>
        <tbody>
          {rows.map((r, i) =>
            'p' in r ? (
              <tr key={i}>
                <td className="num">{r.p.entryId ? <button className="linklike" onClick={() => onOpen(r.p.entryId!)}>{dateTimeOf(r.at, lang)}</button> : dateTimeOf(r.at, lang)}</td>
                <td className="num">{formatTemp(r.p.value, lang)}</td>
                <td><StatusPill status={r.p.ok ? 'ok' : 'deviation'} /></td>
                <td>{tx(r.p.sensor ? 'haccp.chart.sensor' : 'haccp.chart.reading')}{r.p.late ? `, ${tx('haccp.chart.lateSuffix')}` : ''}</td>
              </tr>
            ) : (
              <tr key={i}>
                <td className="num">{dateTimeOf(r.at, lang)}</td>
                <td>–</td>
                <td>{r.g.reason === 'closed' ? tx('haccp.chart.closedDay') : <StatusPill status="overdue" label={tx('haccp.chart.missed')} />}</td>
                <td>{tx(r.g.reason === 'closed' ? 'haccp.chart.closedShort' : 'haccp.chart.noReading')}</td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      {s.readings.length > 0 && <p className="meta">{tx('haccp.chart.readingsNote', { n: s.readings.length, min: formatTemp(Math.min(...s.readings.map((r) => r.value)), lang), max: formatTemp(Math.max(...s.readings.map((r) => r.value)), lang) })}</p>}
    </div>
  );
}
