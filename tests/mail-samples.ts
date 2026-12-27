import { expect } from 'vitest';
import { fill, SYSTEM_TEMPLATES } from '../src/shared/mail.ts';
import type { UiLang } from '../src/shared/lang.ts';
import { msg, type MsgKey } from '../src/server/lang/index.ts';
import { letterHtml, mailHtml, type Frame } from '../src/server/mail/frame.ts';
import { reportHtml } from '../src/server/notify/reportHtml.ts';

/** One example of every mail the product sends, for the tests and for looking at them in a browser. */
export const BASE = 'https://kueche.example/app';
const ORG = 'Testküche <Nord> & Söhne';

export function samples(lang: UiLang) {
  const t = (key: MsgKey, vars?: Record<string, string | number>) => msg(lang, key, vars);
  const de = lang === 'de';
  const frame = (subject: string): Frame => ({ lang, subject, base: BASE, organisation: ORG });
  const system = (subject: string, text: string) => ({ subject, text, html: mailHtml({ ...frame(subject), text }) });
  const notice = (subject: string, text: string, tone?: Frame['tone']) => ({ subject, text, html: mailHtml({ ...frame(subject), text, tone, footer }) });
  const footer = [{ label: t('notify.report.settings'), url: `${BASE}/einstellungen/benachrichtigungen` }, { label: t('notify.report.unsubscribe'), url: `${BASE}/benachrichtigungen/abmelden?t=1.2` }];
  const template = (key: 'invitation' | 'password_reset', link: string) => {
    const v = { name: 'Alex Beispiel', organisation: ORG, link };
    const x = de ? SYSTEM_TEMPLATES[key] : { subject: t(`mail.${key}.subject`), body: t(`mail.${key}.body`) };
    return system(fill(x.subject, v), fill(x.body, v));
  };
  const what = de ? 'Kühlschrank 2 – Temperatur Kühlgeräte' : 'Fridge 2 – Refrigerator temperature';
  const summary = de ? 'Temperatur 9,1 °C über 7,0 °C\nTür stand offen <10 Minuten' : 'Temperature 9.1 °C above 7.0 °C\nDoor was open <10 minutes';
  const alarm = { name: 'TH-04', unit: de ? 'Kühlraum' : 'Cold room', time: '14:05', span: t('notify.span.minutes', { n: 45 }), peak: '11,4 °C' };
  const doc = { name: 'Wartungsvertrag Kühlraum.pdf', date: '26.01.2027', folder: 'Wartung' };
  const document = (day: 'today' | '30') => notice(t(`notify.doc.subject.${day}`, doc), [t(`notify.doc.${day}`, doc), t('notify.doc.folder', doc), t('notify.doc.validUntil', doc), '', t('notify.doc.link', { link: `${BASE}/dokumente/1` })].join('\n'));
  const finding = { title: de ? 'Fliegengitter am Lieferanteneingang defekt' : 'Fly screen at the delivery door broken', date: '20.12.2026' };
  const reportSubject = t('notify.report.subject', { date: '27.12.2026', organisation: ORG });
  const report = [
    t('notify.report.title', { date: '27.12.2026' }), '',
    `== ${ORG} ==`, t('notify.report.counts', { done: 11, late: t('notify.report.late', { n: 1 }), missed: 1, skipped: 0, open: 2 }),
    `- ${t('notify.report.status.missed')}: ${what}`, `- ${t('notify.report.status.open')}: ${de ? 'Fritteuse – Fettwechsel' : 'Fryer – oil change'}`, `- ${t('notify.report.status.open')}: ${de ? 'Reinigung Theke' : 'Counter cleaning'}`, '',
    `== ${t('notify.report.deviations')} ==`, `- ${t('notify.report.devOpen')}: ${summary}`, `- ${t('notify.report.devClosed')}: ${de ? 'Kerntemperatur 68,0 °C unter 72,0 °C' : 'Core temperature 68.0 °C below 72.0 °C'}`, '',
    `== ${t('notify.report.findings')} ==`, `- ${t('notify.report.findingLine', finding)}`, '',
    `== ${t('notify.report.alarms')} ==`, `- ${t('notify.report.alarmLine', { ...alarm, what: t('notify.report.alarmSilent'), ended: '' })}`, '',
    `== ${t('notify.report.documents')} ==`, `- ${t('notify.report.documentLine', doc)}`, '',
    t('notify.report.log', { link: `${BASE}/protokoll` }), t('notify.report.deviationsLink', { link: `${BASE}/abweichungen` }),
  ].join('\n');
  const letter = de ? 'Hallo Alex,\n\nam Freitag schließen wir um 15 Uhr.\nHinweis: Bitte alle Kühlgeräte prüfen.\n\n- Theke\n- Lager\n\nMehr dazu: https://kueche.example/app/aufgaben' : 'Hello Alex,\n\non Friday we close at 15:00.\nNote: please check every fridge.\n\n- Counter\n- Store\n\nMore: https://kueche.example/app/aufgaben';
  const letterSubject = de ? 'Früher Schluss am Freitag' : 'Closing early on Friday';
  return {
    report: { subject: reportSubject, text: report, html: reportHtml({ ...frame(reportSubject), body: report, footer }) },
    deviation: notice(t('notify.deviation.subject', { what }), t('notify.deviation.body', { time: '14:05', what, summary, action: de ? 'Ware in den Kühlraum umgelagert' : 'Moved the goods to the cold room', initials: 'AB', link: `${BASE}/abweichungen/1` }), 'red'),
    sensorSilent: notice(t('notify.silent.subject', alarm), `${t('notify.silent.body', alarm)}\n\n${t('notify.sensor.link', { link: `${BASE}/sensoren/1` })}`),
    sensorLimit: notice(t('notify.limit.subject', alarm), `${t('notify.limit.body', alarm)}\n\n${t('notify.sensor.link', { link: `${BASE}/sensoren/1` })}`),
    reminder: notice(t('notify.reminder.subject.many', { time: '18:00', n: 2 }), [t('notify.reminder.body', { site: ORG, time: '18:00' }), '', `- ${what}`, `- ${de ? 'Reinigung Theke' : 'Counter cleaning'}`, '', t('notify.reminder.link', { link: `${BASE}/` })].join('\n')),
    escalation: notice(t('notify.escalation.subject2', { hours: 48, what }), [t('notify.escalation.body', { hours: 48 }), '', summary, '', t('notify.escalation.link', { link: `${BASE}/abweichungen/1` })].join('\n'), 'amber'),
    finding: notice(t('notify.finding.subject', finding), [t('notify.finding.body', finding), '', finding.title, t('notify.finding.responsible', { name: 'Alex Beispiel' }), '', t('notify.finding.link', { link: `${BASE}/abweichungen/1?ansicht=maengel` })].join('\n'), 'amber'),
    documentToday: document('today'),
    document30: document('30'),
    notifyTest: system(t('notify.test.subject', { brand: 'OpenHACCP' }), t('notify.test.body', { brand: 'OpenHACCP', organisation: ORG, link: `${BASE}/einstellungen/benachrichtigungen` })),
    invitation: template('invitation', `${BASE}/einladung#abc`),
    passwordReset: template('password_reset', `${BASE}/passwort-neu#abc`),
    task: system(t('mail.task.subject', { title: 'Fettabscheider leeren' }), t('mail.task.body', { name: 'Alex Beispiel', by: 'Kim Muster', title: 'Fettabscheider leeren', due: t('mail.task.due', { date: '31.12.2026' }), link: `${BASE}/aufgaben`, organisation: ORG })),
    smtpTest: system(t('mail.test.subject', { brand: 'OpenHACCP', organisation: ORG }), t('mail.test.body', { brand: 'OpenHACCP' })),
    message: { subject: letterSubject, text: letter, html: letterHtml({ ...frame(letterSubject), text: letter, footer: [{ label: 'Rundschreiben abbestellen', url: `${BASE}/abmelden#1.2` }] }) },
  };
}

const words = (s: string) => s.split(/[\s\u00a0]+/).filter(Boolean);
/** What a client shows that drops every style and picture. */
const plain = (html: string) =>
  html.replace(/<!--[\s\S]*?-->|<head>[\s\S]*<\/head>|<div style="display:none[\s\S]*?<\/div>/g, '').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Both parts say the same, nothing is left unfilled, and only the logo loads. */
export function checkMail(m: { subject: string; text: string; html: string }, lang: UiLang, base: string) {
  expect(m.text).not.toBe('');
  expect(m.html).toContain(`<html lang="${lang}">`);
  for (const s of [m.subject, m.text, m.html.replace(/<style>.*?<\/style>/s, '')]) expect(s).not.toMatch(/\{\{?\w+\}|undefined|\bnull\b/);
  // Links may sit on their label; every other word of the text part is there without styles and pictures.
  const shown = plain(m.html);
  for (const w of words(m.text.replace(/== (.*) ==/g, '$1').replace(/^- /gm, '').replace(/(: )?https?:\/\/\S+/g, ''))) expect(shown).toContain(w.replace(/[:·]$/, ''));
  for (const [url] of m.text.matchAll(/https?:\/\/\S+/g)) expect(m.html).toContain(`href="${url}"`);
  // Nothing loads but the logo, and no element leaves its colours to the client's theme.
  expect([...m.html.matchAll(/(?:src|url)[=(]"?([^")]+)/g)].map((x) => x[1])).toEqual([`${base}/logo-mail.png`]);
}
