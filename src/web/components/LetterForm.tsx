import { useState, type FormEvent } from 'react';
import { Field } from './Field.tsx';

/** Subject and text of a letter to one or more persons; the server renders a DIN 5008 PDF, which downloads. */
export function LetterForm({ personIds, onDone }: { personIds: string[]; onDone: () => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    // A PDF answer, so not through api(): that one reads JSON.
    const res = await fetch('/api/v1/letters', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ personIds, subject: f.get('subject'), body: f.get('body') }) });
    setBusy(false);
    if (!res.ok) return setError(((await res.json().catch(() => ({}))) as { title?: string }).title ?? 'Der Brief konnte nicht erstellt werden.');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: 'Briefe.pdf' });
    a.click();
    onDone();
  }
  return (
    <form className="form" noValidate onSubmit={(e) => void submit(e)} aria-label="Brief schreiben">
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <Field label="Betreff" name="subject" required />
      <div className="field"><label htmlFor="letter-body">Text</label><textarea id="letter-body" name="body" className="textarea" rows={8} required /></div>
      <p className="hint">{personIds.length === 1 ? 'Ein Brief' : `${personIds.length} Briefe`} als PDF, nach Postleitzahl sortiert.</p>
      <div className="actions-row" style={{ marginTop: 0 }}><button className="btn btn-primary" aria-busy={busy} disabled={busy}>PDF erstellen</button><button type="button" className="btn btn-ghost" onClick={onDone}>Abbrechen</button></div>
    </form>
  );
}
