import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Delete, Lock } from 'lucide-react';
import type { performerList } from '../../../../shared/haccp/checks.ts';
import type { z } from 'zod';
import { useT } from '../../../i18n/index.ts';
import { loadPerformers } from '../../../offline/index.ts';

export type Performer = z.infer<typeof performerList>[number];

/**
 * Station mode: tap your name, then type your 4-digit PIN. The fourth digit sends. `problem` comes back from the
 * server (wrong PIN, locked) and clears the PIN for the next try.
 */
export function PerformerStep({ onPin, onPick, busy, problem, title }: { onPin: (p: { personId: string; pin: string }) => void; onPick?: (p: Performer | null) => void; busy: boolean; problem: { text: string; locked?: boolean } | null; title?: string }) {
  const t = useT();
  const { data, isPending } = useQuery({ queryKey: ['performers'], queryFn: loadPerformers });
  const [who, setWhoState] = useState<Performer | null>(null);
  // The person's language takes over the capture after the name is tapped (station, design.md §6).
  const setWho = (p: Performer | null) => {
    setWhoState(p);
    onPick?.(p);
  };
  const [pin, setPin] = useState('');

  // A failed try clears the PIN; a lock sends the person back to the names.
  useEffect(() => {
    if (!problem) return;
    setPin('');
    if (problem.locked) setWhoState(null);
  }, [problem]);

  function press(d: string) {
    if (busy || !who) return;
    const next = (pin + d).slice(0, 4);
    setPin(next);
    if (next.length === 4) onPin({ personId: who.id, pin: next });
  }

  if (!who) {
    return (
      <section className="cap-who" aria-labelledby="cap-who-h">
        <h3 id="cap-who-h">{title ?? t('station.who')}</h3>
        <p className="hint">{t('station.tapName')}</p>
        {problem?.locked && <p className="alert alert-error" role="alert">{problem.text}</p>}
        {isPending ? <p className="hint">{t('station.loadingNames')}</p> : !data?.length ? (
          <p className="alert alert-warn">{t('station.noStaff')}</p>
        ) : (
          <ul className="cap-names">
            {data.map((p) => {
              const blocked = !p.hasPin || p.locked;
              return (
                <li key={p.id}>
                  <button type="button" className="cap-name" disabled={blocked} onClick={() => setWho(p)}>
                    <span className="cap-initials" aria-hidden>{p.initials}</span>
                    <span className="cap-name-text">
                      {p.displayName}
                      {!p.hasPin && <small>{t('station.noPin')}</small>}
                      {p.hasPin && p.locked && <small><Lock size={14} aria-hidden /> {t('station.locked')}</small>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  return (
    <section className="cap-pin" aria-labelledby="cap-pin-h">
      <button type="button" className="btn btn-ghost cap-back" onClick={() => { setWho(null); setPin(''); }}><ArrowLeft size={20} aria-hidden className="dir-icon" /> {t('station.otherName')}</button>
      <h3 id="cap-pin-h">{t('pin.title', { name: who.displayName })}</h3>
      <p className="cap-dots" aria-live="polite" aria-label={t('pin.progress', { count: pin.length })}>
        {[0, 1, 2, 3].map((i) => <span key={i} data-on={i < pin.length || undefined} />)}
      </p>
      {problem && !problem.locked && <p className="error" role="alert">{problem.text}</p>}
      {busy && <p className="hint" aria-live="polite">{t('pin.saving')}</p>}
      <div className="cap-keys" role="group" aria-label={t('pin.digits')} dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" disabled={busy} onClick={() => press(d)}>{d}</button>)}
        <span aria-hidden />
        <button type="button" disabled={busy} onClick={() => press('0')}>0</button>
        <button type="button" disabled={busy || !pin} onClick={() => setPin(pin.slice(0, -1))} aria-label={t('pin.delete')}><Delete size={26} aria-hidden /></button>
      </div>
    </section>
  );
}
