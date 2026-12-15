import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { FileDto } from '../../shared/documents.ts';
import { api, uploadAll } from '../lib/api.ts';
import { useFormat } from '../lib/format.ts';
import { useText } from '../lang/index.ts';

/** Files kept with one person (signed forms, certificates, scans). */
export function PersonFiles({ personId, canWrite }: { personId: string; canWrite: boolean }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const { data } = useQuery({ queryKey: ['files', 'person', personId], queryFn: () => api<FileDto[]>(`/files?personId=${personId}`) });
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function upload(list: FileList) {
    setBusy(true);
    setError(await uploadAll(list, { personId }));
    setBusy(false);
    await qc.invalidateQueries({ queryKey: ['files', 'person', personId] });
  }

  if (!data || (!data.length && !canWrite)) return null;
  return (
    <section className="sheet-section" aria-labelledby="m-files">
      <h3 id="m-files">{tx('persons.files.title')}</h3>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {data.length === 0 && <p className="muted">{tx('persons.files.empty')}</p>}
      <ul className="timeline">
        {data.map((f) => (
          <li key={f.id} style={{ gridTemplateColumns: '1fr auto' }}>
            <a href={`/api/v1/files/${f.id}/content`} download={f.name}>{f.name}</a>
            <span className="meta num">{fmt.bytes(f.sizeBytes)}</span>
          </li>
        ))}
      </ul>
      {canWrite && (
        <div className="actions-row">
          <button className="btn" aria-busy={busy} disabled={busy} onClick={() => input.current?.click()}>{tx('persons.files.add')}</button>
          <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ''; }} />
        </div>
      )}
    </section>
  );
}
