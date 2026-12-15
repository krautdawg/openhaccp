import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, CheckCheck, ChevronRight, ClipboardCheck, Languages, ListOrdered, MapPin, Plus, Siren, UserRoundX } from 'lucide-react';
import type { Me, OverviewCounts } from '../../../../shared/auth.ts';
import type { DueView } from '../../../../shared/haccp/checks.ts';
import { LANG_NAME, type Lang } from '../../../../shared/haccp/i18n.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState } from '../../../components/kit/EmptyState.tsx';
import { StatusPill } from '../../../components/kit/StatusPill.tsx';
import { Values } from '../../../components/kit/Values.tsx';
import { STATUS } from '../../../components/kit/status.ts';
import { CaptureScope, setDeviceLang, useLang, useT } from '../../../i18n/index.ts';
import { api } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { waitingRows } from '../../../lib/waiting.ts';
import { loadToday } from '../../../offline/index.ts';
import { CaptureSheet, type Target } from './CaptureSheet.tsx';
import { baseLang, languagesFor } from './lang.ts';
import { useText, useUiLang } from '../../../lang/index.ts';
import { RoundSheet } from './RoundSheet.tsx';
import { AreaSheet, LanguageSheet, OneOffSheet, SyncBar } from './TodayParts.tsx';
import { dayIn, limitText, roundsOf, splitByArea, statusOf, when, type T } from './today.ts';
import '../../../components/kit/kit.css';
import './capture.css';

type Area = { id: string; name: string; completable: number };
type Open = { kind: 'capture'; target: Target } | { kind: 'round'; templateName: string; dues: DueView[] } | { kind: 'area'; area: Area } | { kind: 'oneOff' } | { kind: 'lang' };

/**
 * Heute: the day's checks as tickets on a rail, by area of the site (spec sites-areas), the rest by time of day;
 * missed ones first; rounds, incident report and on-demand checks. All of it in the capture language.
 */
export function TodayPage({ me }: { me: Me }) {
  useTitle(useText()('haccp.today.title'));
  const uiLang = useUiLang().lang;
  const [lang, setLang] = useState<Lang>(() => baseLang(me, uiLang));
  // The UI language can arrive (or change) after mount; follow it unless this device chose a capture language.
  useEffect(() => setLang(baseLang(me, uiLang)), [me, uiLang]);
  return (
    <CaptureScope lang={lang} className="cap-scope">
      <TodayInner me={me} setLang={(l) => { setDeviceLang(l); setLang(l); }} />
    </CaptureScope>
  );
}

function TodayInner({ me, setLang }: { me: Me; setLang: (l: Lang) => void }) {
  const t = useT();
  const lang = useLang();
  const qc = useQueryClient();
  const [siteId, setSiteId] = useState<string | undefined>(undefined);
  const today = useQuery({ queryKey: ['today', siteId ?? null, lang], queryFn: () => loadToday(siteId, lang), refetchInterval: 60_000 });
  const manager = me.permissions.deviations === 'write' || me.permissions.staff === 'write';
  const canPlanDues = me.permissions.deviations === 'write' || me.permissions.plan === 'write';
  const counts = useQuery({ queryKey: ['overview-counts'], queryFn: () => api<OverviewCounts>('/overview/counts'), enabled: manager });
  const canWrite = me.permissions.checks === 'write';
  const [open, setOpen] = useState<Open | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), 8000);
    return () => clearTimeout(timer);
  }, [saved]);

  const data = today.data;
  const tz = data?.timeZone ?? 'Europe/Berlin';
  const dues = data?.dues ?? [];
  const settled = dues.filter((d) => d.status !== 'open').length;
  const { byArea, rest } = splitByArea(dues, data?.areas ?? []);
  const rounds = canWrite ? roundsOf(dues) : [];
  const incident = data?.onDemand.find((x) => x.category === 'incident');
  const onDemand = data?.onDemand.filter((x) => x !== incident) ?? [];
  const site = data?.sites.find((s) => s.id === data.siteId);
  const openDue = (d: DueView) =>
    !canWrite || d.status === 'skipped' ? undefined
    : d.status === 'done' && d.entryId ? () => setOpen({ kind: 'capture', target: { kind: 'correct', entryId: d.entryId!, templateId: d.templateId, equipmentId: d.equipmentId, title: `${d.templateName}${d.equipmentName ? `: ${d.equipmentName}` : ''}` } })
    : () => setOpen({ kind: 'capture', target: { kind: 'due', due: d } });
  const done = (msg: string) => {
    setOpen(null);
    setSaved(msg);
    void qc.invalidateQueries({ queryKey: ['today'] });
    void qc.invalidateQueries({ queryKey: ['overview-counts'] });
  };
  const uiText = useText();
  const uiLang = useUiLang().lang;
  // Jetzt dran for managers: deviations and staff records; missed checks are on this page already.
  const waiting = manager ? waitingRows(counts.data, uiLang).filter((r) => r.key !== 'missed') : [];
  const date = new Date().toLocaleDateString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { weekday: 'long', day: 'numeric', month: 'long' });
  const ticket = (d: DueView, big: string, until: string) => <li key={d.id}><Ticket d={d} big={big} until={until} t={t} onOpen={openDue(d)} /></li>;
  const timed = (d: DueView) => {
    const w = when(d, tz, t, lang);
    // Only a clock time is printed large; "day", "week" and "month" are said by the group head.
    return ticket(d, /^\d/.test(d.slot) ? w.big : '', w.until);
  };

  return (
    <div className="page cap-page">
      <PageHead title={t('today.title')} intro={`${date[0]!.toUpperCase()}${date.slice(1)}${lang === 'de' ? '.' : ''}`} />

      <div className="cap-bar">
        {data && data.sites.length > 1 && !me.station ? (
          <label className="cap-site">
            <MapPin size={20} aria-hidden />
            <span className="sr-only">{t('today.site.switch')}</span>
            <select className="input cap-input" value={data.siteId ?? ''} onChange={(e) => setSiteId(e.target.value)}>
              {data.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        ) : site && data && data.sites.length > 1 ? <span className="cap-site"><MapPin size={20} aria-hidden /> {site.name}</span> : null}
        <button type="button" className="btn cap-lang-btn" onClick={() => setOpen({ kind: 'lang' })} aria-label={`${t('language.button')}: ${LANG_NAME[lang]}`}>
          <Languages size={20} aria-hidden /> <span lang={lang}>{LANG_NAME[lang]}</span>
        </button>
        {incident && canWrite && (
          <button type="button" className="btn cap-incident" onClick={() => setOpen({ kind: 'capture', target: { kind: 'new', templateId: incident.id, title: t('incident.title'), scope: 'organization', equipment: [] } })}>
            <Siren size={20} aria-hidden /> {t('today.incident')}
          </button>
        )}
      </div>

      <p className="cap-saved" role="status" aria-live="polite">{saved && <StatusPill status="done" label={saved} />}</p>

      {!me.station && !me.staffPersonId && canWrite && (
        <p className="alert alert-warn cap-unlinked"><UserRoundX size={18} aria-hidden /> {t('today.unlinked')} {me.permissions.staff === 'write' && <Link to="/team">{t('capture.toTeam')}</Link>}</p>
      )}

      <SyncBar station={me.station} />

      <div className={waiting.length ? 'cockpit' : undefined}>
        <div className="cockpit-main">
          {today.isError && <p className="alert alert-error" role="alert">{t('today.loadFailed')}</p>}
          {!data && !today.isError && <div className="cap-skeleton" aria-hidden />}
          {data?.fromBundle && <p className="hint">{t('offline.fromBundle', { time: new Date().toLocaleTimeString(`${lang === 'en' ? 'en-GB' : lang}-u-nu-latn`, { hour: '2-digit', minute: '2-digit' }) })}</p>}

          {dues.length > 0 && <Progress dues={dues} t={t} />}

          {data && data.missed.length > 0 && (
            <section aria-labelledby="cap-missed" className="cap-group">
              <h2 id="cap-missed">{t('today.missed.title')}</h2>
              <p className="hint">{t('today.missed.hint')}</p>
              <ul className="cap-rail">{data.missed.map((d) => ticket(d, dayIn(d.dueOn, lang), ''))}</ul>
            </section>
          )}

          {rounds.length > 0 && (
            <section aria-labelledby="cap-rounds" className="cap-group">
              <h2 id="cap-rounds">{t('round.heading')}</h2>
              <ul className="cap-new">
                {rounds.map((r) => (
                  <li key={r.templateId}>
                    <button type="button" className="cap-new-btn" onClick={() => setOpen({ kind: 'round', templateName: r.templateName, dues: r.dues })}>
                      <ListOrdered size={22} aria-hidden />
                      <span>{t('round.title', { template: r.templateName })} <small className="cap-count">{t('round.units', { count: r.dues.length })}</small></span>
                      <ChevronRight size={20} aria-hidden className="cap-go dir-icon" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {byArea.map(({ area, items }) => (
            <section key={area.id} aria-labelledby={`cap-a-${area.id}`} className="cap-group cap-area">
              <div className="cap-area-head">
                <h2 id={`cap-a-${area.id}`}>{area.name}</h2>
                {canWrite && area.completable > 0 && (
                  <button type="button" className="btn cap-area-btn" onClick={() => setOpen({ kind: 'area', area })}>
                    <CheckCheck size={20} aria-hidden /> {t('area.complete')} <span className="cap-count">({area.completable})</span>
                  </button>
                )}
              </div>
              <ul className="cap-rail">{items.map(timed)}</ul>
            </section>
          ))}

          {rest.map((g) => (
            <section key={g.key} aria-labelledby={`cap-g-${g.key}`} className="cap-group cap-area">
              <div className="cap-area-head"><h2 id={`cap-g-${g.key}`}>{g.key === 'none' ? t('area.none') : t(`today.group.${g.key}`)}</h2></div>
              <ul className="cap-rail">{g.items.map(timed)}</ul>
            </section>
          ))}

          {data && dues.length > 0 && settled === dues.length && data.missed.length === 0 && <p className="alert alert-ok">{t('today.allDone')}</p>}

          {onDemand.length > 0 && (
            <section aria-labelledby="cap-new" className="cap-group">
              <h2 id="cap-new">{t('today.new.title')}</h2>
              <p className="hint">{t('today.new.hint')}</p>
              <ul className="cap-new">
                {onDemand.map((x) => (
                  <li key={x.id}>
                    <button type="button" className="cap-new-btn" disabled={!canWrite} onClick={() => setOpen({ kind: 'capture', target: { kind: 'new', templateId: x.id, title: x.name, scope: x.scope, equipment: x.equipment } })}>
                      <Plus size={22} aria-hidden />
                      <span>{x.name}</span>
                      <ChevronRight size={20} aria-hidden className="cap-go dir-icon" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {canPlanDues && !me.station && data && (
            <button type="button" className="btn btn-ghost cap-oneoff" onClick={() => setOpen({ kind: 'oneOff' })}><CalendarPlus size={20} aria-hidden /> {t('today.oneOff.create')}</button>
          )}

          {data && dues.length === 0 && data.missed.length === 0 && onDemand.length === 0 && (
            <EmptyState icon={ClipboardCheck} title={t('today.empty.title')} action={me.permissions.plan === 'write' ? <Link className="btn btn-primary" to="/einrichtung">{t('today.setup')}</Link> : undefined}>
              {me.permissions.plan === 'write' ? t('today.empty.owner') : t('today.empty.staff')}
            </EmptyState>
          )}
        </div>

        {waiting.length > 0 && (
          <aside className="aside" aria-labelledby="cap-now" lang="de" dir="ltr">
            <h2 id="cap-now">{uiText('haccp.today.now')}</h2>
            <ol className="waiting">
              {waiting.map((r) => (
                <li key={r.key}>
                  <span className="what">{r.what}</span>
                  <span className="why">{r.why}</span>
                  <Link className="btn" to={r.to} aria-label={`${r.action}: ${r.what}`}><span>{r.action}</span><ChevronRight size={18} aria-hidden /></Link>
                </li>
              ))}
            </ol>
          </aside>
        )}
      </div>

      {open?.kind === 'capture' && <CaptureSheet target={open.target} station={me.station} canWrite={canWrite} canPostpone={canPlanDues} siteId={data?.siteId ?? null} onClose={() => setOpen(null)} onSaved={done} />}
      {open?.kind === 'round' && <RoundSheet templateName={open.templateName} dues={open.dues} station={me.station} onClose={() => setOpen(null)} onSaved={done} />}
      {open?.kind === 'area' && <AreaSheet area={open.area} station={me.station} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'oneOff' && <OneOffSheet siteId={data?.siteId ?? null} onClose={() => setOpen(null)} onDone={done} />}
      {open?.kind === 'lang' && <LanguageSheet langs={languagesFor(me)} current={lang} canSave={!me.station && !!me.staffPersonId} onPick={setLang} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** One due check as a ticket: when (large), what, where, the limit, notes, status as icon plus word. */
function Ticket({ d, big, until, t, onOpen }: { d: DueView; big: string; until: string; t: T; onOpen?: () => void }) {
  const lang = useLang();
  const s = statusOf(d, t);
  const limit = d.limits[0];
  const body = (
    <>
      {big && <span className="kit-tile-time" dir="ltr">{big}</span>}
      <span className="kit-tile-title">{d.templateName}</span>
      {d.equipmentName && <span className="kit-tile-place">{d.equipmentName}</span>}
      {limit && <span className="cap-limit"><Values text={t('today.limit', { limit: limitText(limit, t, lang) })} /></span>}
      {d.origin === 'one_off' && <span className="cap-tag">{t('today.oneOff')}</span>}
      {d.origin === 'sensor' && <span className="cap-tag">{t('today.sensorDue')}</span>}
      {d.note && <span className="cap-note-line">{t('today.note', { note: d.note })}</span>}
      {d.postponeReason && <span className="cap-note-line">{t('today.postponed', { reason: d.postponeReason })}</span>}
      <span className="kit-tile-foot">
        <StatusPill status={s.status} label={s.label} />
        {d.status === 'open' && <span className="cap-until"><Values text={until} /></span>}
        {d.late && <span className="cap-until">{t('today.late')}</span>}
        {d.status === 'skipped' && d.skipReason && <span className="cap-until">{d.skipReason}</span>}
        {d.status === 'done' && onOpen && <span className="cap-until">{t('today.correct')}</span>}
        {onOpen && <ChevronRight size={22} aria-hidden className="kit-tile-go dir-icon" />}
      </span>
    </>
  );
  return onOpen ? <button type="button" className="kit-tile cap-tile" data-s={s.status} onClick={onOpen}>{body}</button> : <div className="kit-tile cap-tile" data-s={s.status}>{body}</div>;
}

/** The day as stubs on a rail: one per due check, in time order, with "x von y erledigt". */
function Progress({ dues, t }: { dues: DueView[]; t: T }) {
  // By deadline: timed checks first, then the day, the week, the month.
  const sorted = [...dues].sort((a, b) => a.windowEnd.localeCompare(b.windowEnd) || a.windowStart.localeCompare(b.windowStart));
  const settled = dues.filter((d) => d.status !== 'open').length;
  // The numbers are bold wherever the language puts them (Turkish names the total first).
  const parts = t('today.progress').split(/(\{done\}|\{total\})/);
  return (
    <section className="kit-day cap-day" aria-label={t('today.progress.label')}>
      <p className="kit-day-count">{parts.map((p, i) => (p === '{done}' ? <strong key={i}>{settled}</strong> : p === '{total}' ? <strong key={i}>{dues.length}</strong> : p))}</p>
      <ol className="kit-day-rail" dir="ltr">
        {sorted.map((d) => {
          const s = statusOf(d, t);
          const { icon: Icon } = STATUS[s.status];
          const stub = d.slot === 'day' || d.slot === 'week' || d.slot === 'month' ? t(`today.stub.${d.slot}`) : d.slot;
          const what = `${d.templateName}${d.equipmentName ? `, ${d.equipmentName}` : ''}: ${s.label}`;
          return (
            <li key={d.id} data-s={s.status} title={what}>
              <span><bdi className="kit-day-time" dir="ltr">{stub}</bdi><Icon size={18} strokeWidth={2.5} aria-hidden /><span className="sr-only">{what}</span></span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
