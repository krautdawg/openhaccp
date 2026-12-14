import { useState } from 'react';
import { Link } from 'react-router';
import { Check, ChevronRight, Copy, Star } from 'lucide-react';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { useTitle } from '../lib/useTitle.ts';

/** A command or address to copy, with its own copy button. */
function CopyLine({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
      setTimeout(() => setState('idle'), 2000);
    } catch {
      // No clipboard (plain HTTP, permission denied): say so; the text stays focusable and selectable.
      setState('failed');
    }
  }
  return (
    <div className="demo-copy">
      <span className="demo-copy-label">{label}</span>
      <div className="demo-copy-row">
        <pre tabIndex={0} aria-label={label}>{text}</pre>
        <button type="button" className="icon-btn" onClick={() => void copy()} aria-label={`${label}: kopieren`}>
          {state === 'copied' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        </button>
      </div>
      <p className="demo-copy-status" role="status">{state === 'copied' ? 'Kopiert.' : state === 'failed' ? 'Kopieren geht hier nicht. Markier den Text und kopier ihn selbst.' : ''}</p>
    </div>
  );
}

/**
 * The public demo's front door (DEMO_MODE only): look as the board, as a member, or connect an agent. Each way in is
 * a row led by its own court line, like a group in the app.
 */
export function DemoStart({ resetHours, stars }: { resetHours: number | null; stars: number | null }) {
  useTitle('Demo');
  const origin = window.location.origin;
  return (
    <AuthLayout>
      <h1>OpenVerein ausprobieren</h1>
      <p>Ein erfundener Sportverein mit Mitgliedern, Beiträgen, Terminen und Buchhaltung. Schau ihn Dir an, wie Du magst.</p>
      <ul className="demo-ways">
        <li>
          <Link to="/anmelden" className="demo-way" style={{ ['--court' as string]: 'var(--court-blau)' }}>
            <span>
              <span className="demo-way-title">Als Vorstand ansehen</span>
              <span className="demo-way-meta">Die Verwaltung mit allen Rechten. Die Zugangsdaten stehen auf der Anmeldeseite.</span>
            </span>
            <ChevronRight size={18} aria-hidden />
          </Link>
        </li>
        <li>
          <a href="/portal" className="demo-way" style={{ ['--court' as string]: 'var(--court-gruen)' }}>
            <span>
              <span className="demo-way-title">Als Mitglied ansehen</span>
              <span className="demo-way-meta">Das Mitgliederportal. Statt einer E-Mail steht der Code gleich im Feld.</span>
            </span>
            <ChevronRight size={18} aria-hidden />
          </a>
        </li>
      </ul>

      <section className="demo-agent" aria-labelledby="demo-agent-h">
        <h2 id="demo-agent-h">KI-Agent verbinden</h2>
        <p>Claude, ChatGPT oder ein Skript sehen dann genau, was Du nach der Anmeldung siehst.</p>
        <CopyLine label="claude.ai oder ChatGPT: Adresse für einen eigenen Connector" text={`${origin}/mcp`} />
        <CopyLine label="Claude Code: das Plugin installieren" text={`/plugin marketplace add KI-Klub-Werder-e-V/openverein\n/plugin install openverein@openverein`} />
        <CopyLine label="Adresse des Vereins, wenn das Plugin danach fragt (club_url)" text={origin} />
        <CopyLine label="Terminal: die Kommandozeile ov laden (Token unter Agenten)" text={`curl -fsSLO ${origin}/ov.mjs`} />
      </section>

      <p className="demo-note">
        Alle Personen, Zahlen und Vorgänge hier sind erfunden.{' '}
        {resetHours ? `Die Demo fängt ${resetHours === 1 ? 'jede Stunde' : `alle ${resetHours} Stunden`} von vorn an.` : 'Gib keine echten Daten ein.'}{' '}
        <a href="https://github.com/KI-Klub-Werder-e-V/openverein" className="demo-github">
          {/* GitHub mark: lucide no longer ships brand icons. */}
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
          Quellcode auf GitHub
          {typeof stars === 'number' && (
            <span className="demo-github-stars" aria-label={`${stars} Sterne`}>
              <Star size={14} aria-hidden />
              {stars.toLocaleString('de-DE')}
            </span>
          )}
        </a>
      </p>
    </AuthLayout>
  );
}
