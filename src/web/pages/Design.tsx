import { useState, type ReactNode } from 'react';
import { ClipboardCheck, Save, Thermometer } from 'lucide-react';
import { Navigate } from 'react-router';
import type { Me } from '../../shared/auth.ts';
import { PageHead } from '../components/PageHead.tsx';
import { BigAction, CheckTile, DayStrip, DeviationNote, DueBadge, EmptyState, SignOff, StatusPill, TemperatureInput, YesNo, type CheckStatus, type Deviation, type SignOffValue } from '../components/kit/index.ts';
import { useTitle } from '../lib/useTitle.ts';

/** Fixed clock for the examples, so the page looks the same on every visit and in screenshots. */
const at = (h: number, m = 0) => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
};
const NOW = at(14, 10);
const DAY: { id: string; title: string; due: Date; status: CheckStatus }[] = [
  { id: 'a', title: 'Wareneingang Molkerei', due: at(7), status: 'ok' },
  { id: 'b', title: 'Kühlraum 1', due: at(8), status: 'ok' },
  { id: 'c', title: 'Tiefkühler', due: at(8, 5), status: 'ok' },
  { id: 'd', title: 'Frittieröl', due: at(11), status: 'deviation' },
  { id: 'e', title: 'Reinigung Arbeitsflächen', due: at(12), status: 'done' },
  { id: 'f', title: 'Kühlraum 1', due: at(13, 30), status: 'overdue' },
  { id: 'g', title: 'Kerntemperatur Hähnchen', due: at(14, 30), status: 'open' },
  { id: 'h', title: 'Kühlraum 1', due: at(18), status: 'open' },
  { id: 'i', title: 'Reinigung Küche', due: at(22), status: 'open' },
];

/** Reference for feature builders and reviewers: every kit component in its states. Admins only; linked from the settings. */
export function Design({ me }: { me: Me }) {
  useTitle('Gestaltung');
  const [cold, setCold] = useState('4,5');
  const [warm, setWarm] = useState('9');
  const [core, setCore] = useState('');
  const [freezer, setFreezer] = useState('-18');
  const [clean, setClean] = useState<boolean | null>(null);
  const [pest, setPest] = useState<boolean | null>(true);
  const [pestReason, setPestReason] = useState('Fraßspuren am Mehlsack, Lager 2');
  const [sign, setSign] = useState<SignOffValue>({ name: 'MK', signature: null });
  const [dev, setDev] = useState<Deviation>({ problem: 'Kühlraum 1 zeigte 9 °C, Tür stand offen.', action: '' });
  const [busy, setBusy] = useState(false);
  if (!me.roles.includes('Inhaber:in')) return <Navigate to="/" replace />;

  return (
    <div className="page">
      <PageHead title="Gestaltung" intro="Die Bausteine für Kontrollseiten, jeweils in ihren Zuständen. Alle Werte hier sind Beispiele. Quelle: src/web/components/kit/, Regeln: DESIGN.md." />

      <Spec name="DayStrip" note="Die Kontrollen des Tages als Abschnitte auf der Schiene, nach Uhrzeit. Kompakt für den Seitenkopf; antippen öffnet die Kontrolle.">
        <DayStrip items={DAY} onSelect={() => undefined} />
      </Spec>

      <Spec name="CheckTile" note="Eine fällige Kontrolle als Bon. Die ganze Fläche ist der Knopf. Erledigte Bons bleiben stehen und bekommen ihren Stempel.">
        <div className="design-tiles">
          <CheckTile title="Kerntemperatur Hähnchen" place="Kombidämpfer" due={at(14, 30)} now={NOW} status="open" onOpen={() => undefined} />
          <CheckTile title="Kühlraum 1" place="Fleisch und Wurst" due={at(13, 30)} now={NOW} status="overdue" onOpen={() => undefined} />
          <CheckTile title="Frittieröl" place="Fritteuse links" due={at(11)} now={NOW} status="deviation" result="TPM 27 %" onOpen={() => undefined} />
          <CheckTile title="Tiefkühler" place="Lager" due={at(8, 5)} now={NOW} status="ok" result="-19 °C" onOpen={() => undefined} />
          <CheckTile title="Reinigung Arbeitsflächen" due={at(12)} now={NOW} status="done" onOpen={() => undefined} />
        </div>
      </Spec>

      <Spec name="TemperatureInput" note="Große Eingabe für den Ziffernblock, Einheit und Grenzwert immer sichtbar. ± wechselt das Vorzeichen, weil vielen Handy-Ziffernblöcken das Minus fehlt.">
        <div className="design-grid">
          <TemperatureInput label="Kühlraum 1" value={cold} onChange={setCold} max={7} />
          <TemperatureInput label="Kühlraum 1 (zu warm)" value={warm} onChange={setWarm} max={7} />
          <TemperatureInput label="Kerntemperatur Hähnchen" value={core} onChange={setCore} min={72} />
          <TemperatureInput label="Tiefkühler" value={freezer} onChange={setFreezer} max={-18} />
        </div>
      </Spec>

      <Spec name="YesNo" note="Zwei große Antworten; die Begründung erscheint nur bei der Antwort, die eine braucht.">
        <div className="design-grid">
          <YesNo question="Arbeitsflächen gereinigt und desinfiziert?" value={clean} onChange={setClean} />
          <YesNo question="Schädlingsbefall bemerkt?" value={pest} onChange={setPest} reasonOn reason={pestReason} onReasonChange={setPestReason} reasonLabel="Was und wo?" />
        </div>
      </Spec>

      <Spec name="DeviationNote" note="Was war nicht in Ordnung, was wurde getan: beides Pflicht, beides liest die Kontrolle.">
        <div className="design-narrow">
          <DeviationNote value={dev} onChange={setDev} measured="9 °C" errors={dev.action ? undefined : { action: 'Bitte schreib auf, was Du getan hast.' }} />
        </div>
      </Spec>

      <Spec name="SignOff" note="Name oder Kürzel ist Pflicht, die Unterschrift auf Wunsch (SignaturePad).">
        <div className="design-narrow">
          <SignOff value={sign} onChange={setSign} withSignature />
        </div>
      </Spec>

      <Spec name="BigAction" note="Der Daumenknopf: einer pro Bildschirm, volle Breite, mindestens 64 px hoch.">
        <div className="design-grid">
          <BigAction icon={Save} sub="Kühlraum 1 · 4,5 °C" busy={busy} onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 1200); }}>Kontrolle speichern</BigAction>
          <BigAction tone="secondary" icon={Thermometer}>Nochmal messen</BigAction>
          <BigAction tone="danger">Abweichung erfassen</BigAction>
          <BigAction disabled>Kontrolle speichern</BigAction>
        </div>
      </Spec>

      <Spec name="StatusPill und DueBadge" note="Status immer mit Symbol und Wort. Fälligkeit in Worten mit Uhrzeit.">
        <div className="design-row">
          {(['open', 'overdue', 'ok', 'deviation', 'done'] as const).map((s) => <StatusPill key={s} status={s} />)}
        </div>
        <div className="design-row">
          <DueBadge due={at(14, 30)} now={NOW} />
          <DueBadge due={at(18)} now={NOW} />
          <DueBadge due={at(13, 30)} now={NOW} />
        </div>
      </Spec>

      <Spec name="EmptyState" note="Sagt, wofür die leere Liste da ist, und nennt den einen Schritt, der sie füllt.">
        <EmptyState icon={ClipboardCheck} title="Noch keine Kontrollen geplant" action={<button className="btn btn-primary">Ersten Kontrollplan anlegen</button>}>
          Lege fest, was wann geprüft wird, zum Beispiel die Kühlung zweimal am Tag. Danach erscheinen die Kontrollen hier als Bons.
        </EmptyState>
      </Spec>

      <Spec name="Farben" note="Aus src/web/styles/tokens.css. Rot nur für Abweichungen, Bernstein für Überfälliges, Grün für In Ordnung.">
        <ul className="design-swatches">
          {['rail', 'accent', 'ground', 'paper', 'ink', 'ink-2', 'line-strong', 'ok', 'warn', 'danger'].map((t) => (
            <li key={t}><span style={{ background: `var(--${t})` }} />--{t}</li>
          ))}
        </ul>
      </Spec>
    </div>
  );
}

function Spec({ name, note, children }: { name: string; note: string; children: ReactNode }) {
  const id = `spec-${name.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <section className="design-spec" aria-labelledby={id}>
      <header>
        <h2 id={id}>{name}</h2>
        <p>{note}</p>
      </header>
      <div className="design-stage">{children}</div>
    </section>
  );
}
