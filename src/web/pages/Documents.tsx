import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { CalendarCheck, CalendarClock, CalendarX, ChevronRight, FileText, Folder as FolderIcon, Lock, Upload } from 'lucide-react';
import type { Me } from '../../shared/auth.ts';
import { RETENTION_LABEL, type FileDto, type Folder } from '../../shared/documents.ts';
import { useText } from '../lang/index.ts';
import { Field } from '../components/Field.tsx';
import { InlineEdit } from '../components/InlineEdit.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { api, ApiError, uploadAll, uploadFile } from '../lib/api.ts';
import { useFormat } from '../lib/format.ts';
import { todayLocal } from '../lib/hooks.ts';
import { useTitle } from '../lib/useTitle.ts';

type Retention = keyof typeof RETENTION_LABEL;

/** Validity of a document as icon and words: "gültig bis …", "läuft in n Tagen ab", "abgelaufen". */
function Validity({ until }: { until: string }) {
  const tx = useText();
  const fmt = useFormat();
  const days = Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${todayLocal()}T00:00:00Z`)) / 86_400_000);
  const [Icon, text, color] =
    days < 0 ? [CalendarX, tx('documents.validity.expired', { date: fmt.day(until) }), 'var(--danger)']
    : days === 0 ? [CalendarClock, tx('documents.validity.today'), 'var(--warn)']
    : days <= 30 ? [CalendarClock, days === 1 ? tx('documents.validity.inOne') : tx('documents.validity.inDays', { days }), 'var(--warn)']
    : [CalendarCheck, tx('documents.validity.until', { date: fmt.day(until) }), 'var(--ink-3)'];
  return <span className="validity" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--s-1)', fontSize: 'var(--text-xs)', fontWeight: days <= 30 ? 700 : 400, color }}><Icon size={14} strokeWidth={2.5} aria-hidden />{text}</span>;
}

export function Documents({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('documents.title'));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { id: fileId } = useParams();
  const [params] = useSearchParams();
  const folderId = params.get('ordner') ?? undefined;
  const canWrite = me.permissions.documents === 'write';
  const folders = useQuery({ queryKey: ['folders'], queryFn: () => api<Folder[]>('/folders') });
  const files = useQuery({ queryKey: ['files', folderId ?? 'root'], queryFn: () => api<FileDto[]>(`/files${folderId ? `?folderId=${folderId}` : ''}`) });
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const current = folders.data?.find((f) => f.id === folderId);
  const trail: Folder[] = [];
  for (let f = current, depth = 0; f && depth < 100; f = folders.data?.find((x) => x.id === f!.parentId), depth++) trail.unshift(f);
  const children = folders.data?.filter((f) => (f.parentId ?? undefined) === folderId) ?? [];
  const open = (id?: string) => navigate(id ? `/dokumente?ordner=${id}` : '/dokumente');

  async function upload(list: FileList | File[]) {
    if (!list.length) return;
    setBusy(true);
    setError(await uploadAll(list, { folderId }));
    setBusy(false);
    await qc.invalidateQueries({ queryKey: ['files'] });
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (canWrite) void upload(e.dataTransfer.files);
  }

  return (
    <div className="page" onDragOver={(e) => { e.preventDefault(); if (canWrite) setDragging(true); }} onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)} onDrop={onDrop}>
      <PageHead
        title={tx('documents.title')}
        intro={tx('documents.intro')}
        actions={canWrite && (
          <>
            <button className="btn" onClick={() => setCreating(true)}>{tx('documents.newFolder')}</button>
            <button className="btn btn-primary" aria-busy={busy} disabled={busy} onClick={() => input.current?.click()}><Upload size={16} aria-hidden /> {tx('documents.upload')}</button>
            <input ref={input} type="file" multiple hidden onChange={(e) => { void upload(e.target.files ?? []); e.target.value = ''; }} />
          </>
        )}
      />

      <nav className="crumbs" aria-label={tx('documents.trail')}>
        {trail.length ? <button className="linklike" onClick={() => open()}>{tx('documents.all')}</button> : <span aria-current="page">{tx('documents.all')}</span>}
        {trail.map((f, i) => (
          <span key={f.id}>
            <ChevronRight size={14} aria-hidden />
            {i === trail.length - 1 ? <span aria-current="page">{f.name}</span> : <button className="linklike" onClick={() => open(f.id)}>{f.name}</button>}
          </span>
        ))}
        {current && canWrite && <button className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setRenaming(true)}>{tx('documents.editFolder')}</button>}
      </nav>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="table-wrap drop" data-dragging={dragging}>
        {files.data && children.length === 0 && files.data.length === 0 ? (
          <div className="empty-state">
            <h3>{current ? tx('documents.empty.folder') : tx('documents.empty.none')}</h3>
            <p>{canWrite ? tx('documents.empty.writeHint') : tx('documents.empty.readHint')}</p>
          </div>
        ) : (
          <table className="table" aria-label={current ? tx('documents.folderLabel', { name: current.name }) : tx('documents.title')}>
            <thead><tr><th scope="col">{tx('documents.name')}</th><th scope="col" className="hide-sm">{tx('documents.retention')}</th><th scope="col" className="num hide-sm">{tx('documents.size')}</th><th scope="col" className="num">{tx('documents.changed')}</th></tr></thead>
            <tbody>
              {children.map((f) => (
                <tr key={f.id} data-href tabIndex={0} onClick={() => open(f.id)} onKeyDown={(e) => e.key === 'Enter' && open(f.id)}>
                  <td><span className="file-name"><FolderIcon size={16} aria-hidden /> <span className="name">{f.name}</span></span></td>
                  <td className="hide-sm" /><td className="hide-sm" /><td />
                </tr>
              ))}
              {files.data?.map((f) => (
                <tr key={f.id} data-href tabIndex={0} aria-selected={f.id === fileId} onClick={() => navigate(`/dokumente/${f.id}${folderId ? `?ordner=${folderId}` : ''}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/dokumente/${f.id}${folderId ? `?ordner=${folderId}` : ''}`)}>
                  <td><span className="file-name"><FileText size={16} aria-hidden /> <span className="name">{f.name}</span>{f.version > 1 && <span className="meta">v{f.version}</span>}{f.legalHold && <Lock size={12} aria-label={tx('documents.legalHold')} />}</span>{f.validUntil && <div><Validity until={f.validUntil} /></div>}</td>
                  <td className="hide-sm">{f.retentionClass === 'document' ? '' : tx(`documents.retention.${f.retentionClass as Retention}.short`)}</td>
                  <td className="num hide-sm">{fmt.bytes(f.sizeBytes)}</td>
                  <td className="num">{fmt.date(f.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {dragging && <p className="meta" role="status">{current ? tx('documents.dropInto', { name: current.name }) : tx('documents.dropHere')}</p>}

      {creating && <FolderSheet parent={current} onClose={() => setCreating(false)} />}
      {renaming && current && <FolderSheet folder={current} onClose={() => setRenaming(false)} />}
      <FileSheet id={fileId ?? null} folders={folders.data ?? []} canWrite={canWrite} canHold={canWrite} onClose={() => navigate(folderId ? `/dokumente?ordner=${folderId}` : '/dokumente')} onOpen={(nid) => navigate(`/dokumente/${nid}${folderId ? `?ordner=${folderId}` : ''}`, { replace: true })} />
    </div>
  );
}

function FolderSheet({ folder, parent, onClose }: { folder?: Folder; parent?: Folder; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const tx = useText();
  const [error, setError] = useState<ApiError>();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(undefined);
    try {
      const body = { name: f.get('name') };
      const saved = folder ? await api<Folder>(`/folders/${folder.id}`, { method: 'PATCH', body }) : await api<Folder>('/folders', { method: 'POST', body: { ...body, parentId: parent?.id ?? null } });
      await qc.invalidateQueries({ queryKey: ['folders'] });
      onClose();
      if (!folder) navigate(`/dokumente?ordner=${saved.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }
  async function remove() {
    try {
      await api(`/folders/${folder!.id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['folders'] });
      onClose();
      navigate(folder!.parentId ? `/dokumente?ordner=${folder!.parentId}` : '/dokumente');
    } catch (err) {
      setError(err instanceof ApiError ? err : undefined);
    }
  }

  return (
    <Sheet title={folder ? tx('documents.folderTitle', { name: folder.name }) : parent ? tx('documents.newFolderIn', { name: parent.name }) : tx('documents.newFolderTitle')} open onClose={onClose}>
      <form className="form" noValidate onSubmit={submit}>
        {error && <div className="alert alert-error" role="alert">{error.problem.detail ?? error.problem.title}</div>}
        <Field label={tx('documents.name')} name="name" required defaultValue={folder?.name} placeholder={tx('documents.folderName.placeholder')} error={error?.fieldError('name')} />
        <div className="actions-row">
          <button className="btn btn-primary">{folder ? tx('shell.save') : tx('documents.newFolder')}</button>
          {folder && <button type="button" className="btn btn-ghost btn-danger" onClick={() => void remove()}>{tx('documents.deleteFolder')}</button>}
        </div>
      </form>
    </Sheet>
  );
}

export function FileSheet({ id, folders, canWrite, canHold, onClose, onOpen }: { id: string | null; folders: Folder[]; canWrite: boolean; canHold: boolean; onClose: () => void; onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const versions = useQuery({ queryKey: ['file-versions', id], queryFn: () => api<FileDto[]>(`/files/${id}/versions`), enabled: !!id });
  const f = versions.data?.[0];
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const replace = useRef<HTMLInputElement>(null);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['files'] }), qc.invalidateQueries({ queryKey: ['file-versions', id] })]);
  async function patch(body: Record<string, unknown>) {
    setError(undefined);
    try {
      await api(`/files/${id}`, { method: 'PATCH', body });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : tx('shell.failed'));
    }
  }
  async function newVersion(file: File) {
    setError(undefined);
    try {
      const v = await uploadFile<FileDto>(`/files/${id}/versions`, file, {});
      await qc.invalidateQueries({ queryKey: ['files'] });
      onOpen(v.id);
    } catch (err) {
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : tx('shell.api.uploadFailed'));
    }
  }
  async function remove() {
    try {
      await api(`/files/${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['files'] });
      onClose();
    } catch (err) {
      setConfirmDelete(false);
      setError(err instanceof ApiError ? (err.problem.detail ?? err.problem.title) : tx('shell.failed'));
    }
  }

  const deletable = f && !f.legalHold && !(f.retainUntil && f.retainUntil > new Date().toISOString().slice(0, 10));
  return (
    <Sheet title={f?.name ?? tx('documents.file')} open={!!id} onClose={() => { setError(undefined); setConfirmDelete(false); onClose(); }}>
      {!f && <div className="skeleton" style={{ width: '60%' }} />}
      {f && (
        <>
          <div className="actions-row" style={{ marginTop: 0 }}>
            <a className="btn btn-primary" href={`/api/v1/files/${f.id}/content`} download={f.name}>{tx('documents.download')}</a>
            {/^(application\/pdf|image\/)/.test(f.mimeType) && <a className="btn" href={`/api/v1/files/${f.id}/content?inline=true`} target="_blank" rel="noreferrer">{tx('documents.view')}</a>}
            {canWrite && <button className="btn" onClick={() => replace.current?.click()}>{tx('documents.newVersion')}</button>}
            <input ref={replace} type="file" hidden onChange={(e) => { const x = e.target.files?.[0]; if (x) void newVersion(x); e.target.value = ''; }} />
          </div>
          {error && <div className="alert alert-error" role="alert" style={{ marginTop: 'var(--s-3)' }}>{error}</div>}
          <section className="sheet-section">
            <dl className="facts">
              <dt>{tx('documents.name')}</dt><dd>{canWrite ? <InlineEdit label={tx('documents.fileName')} value={f.name} onSave={(name) => patch({ name })} /> : f.name}</dd>
              {!f.personId && (
                <>
                  <dt>{tx('documents.folder')}</dt>
                  <dd>
                    {canWrite ? (
                      <select className="select" aria-label={tx('documents.folder')} value={f.folderId ?? ''} onChange={(e) => void patch({ folderId: e.target.value || null })}>
                        <option value="">{tx('documents.topLevel')}</option>
                        {folders.map((x) => <option key={x.id} value={x.id}>{pathOf(folders, x)}</option>)}
                      </select>
                    ) : (folders.find((x) => x.id === f.folderId)?.name ?? tx('documents.topLevel'))}
                  </dd>
                </>
              )}
              <dt>{tx('documents.retention')}</dt>
              <dd>
                {canWrite ? (
                  <select className="select" aria-label={tx('documents.retention')} value={f.retentionClass} onChange={(e) => void patch({ retentionClass: e.target.value })}>
                    {(Object.keys(RETENTION_LABEL) as Retention[]).map((k) => <option key={k} value={k}>{tx(`documents.retention.${k}`)}</option>)}
                  </select>
                ) : tx(`documents.retention.${f.retentionClass as Retention}`)}
                {f.retainUntil && <div className="meta">{tx('documents.retainUntil', { date: fmt.day(f.retainUntil) })}</div>}
              </dd>
              <dt>{tx('documents.validUntil')}</dt>
              <dd>
                {canWrite ? (
                  <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'center' }}>
                    <input type="date" className="input" style={{ width: 'auto' }} aria-label={tx('documents.validUntil')} value={f.validUntil ?? ''} onChange={(e) => e.target.value && void patch({ validUntil: e.target.value })} />
                    {f.validUntil && <button type="button" className="btn btn-ghost" onClick={() => void patch({ validUntil: null })}>{tx('documents.remove')}</button>}
                  </span>
                ) : f.validUntil ? fmt.day(f.validUntil) : tx('documents.unlimited')}
                <div className="meta">{f.validUntil ? <Validity until={f.validUntil} /> : tx('documents.validityHint')}</div>
              </dd>
              <dt>{tx('documents.legalHold')}</dt>
              <dd>{canHold ? <label className="check"><input type="checkbox" checked={f.legalHold} onChange={(e) => void patch({ legalHold: e.target.checked })} /> {f.legalHold ? tx('documents.holdActive') : tx('documents.holdNone')}</label> : f.legalHold ? tx('documents.holdActive') : tx('documents.holdNone')}</dd>
              <dt>{tx('documents.size')}</dt><dd className="num">{fmt.bytes(f.sizeBytes)}</dd>
              <dt>{tx('documents.checksum')}</dt><dd><code className="meta" title="SHA-256">{f.sha256.slice(0, 16)}…</code></dd>
            </dl>
          </section>
          <section className="sheet-section" aria-labelledby="f-versions">
            <h3 id="f-versions">{tx('documents.versions')}</h3>
            <ol className="timeline">
              {versions.data!.map((v) => (
                <li key={v.id} style={{ gridTemplateColumns: 'auto 1fr auto' }}>
                  <span className="meta num">v{v.version}</span>
                  <span>{fmt.date(v.createdAt)}{v.uploadedBy && <span className="muted"> · {v.uploadedBy}</span>}<span className="muted"> · {fmt.bytes(v.sizeBytes)}</span></span>
                  <a href={`/api/v1/files/${v.id}/content`} download={v.name}>{tx('documents.load')}</a>
                </li>
              ))}
            </ol>
          </section>
          {canWrite && (
            <div className="actions-row">
              {confirmDelete ? (
                <><span>{tx('documents.confirmDelete')}</span><button className="btn btn-danger" onClick={() => void remove()}>{tx('documents.yesDelete')}</button><button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>{tx('shell.cancel')}</button></>
              ) : (
                <button className="btn btn-ghost btn-danger" disabled={!deletable} title={deletable ? undefined : tx('documents.deleteBlocked')} onClick={() => setConfirmDelete(true)}>{tx('documents.delete')}</button>
              )}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

function pathOf(folders: Folder[], f: Folder) {
  const parts = [f.name];
  for (let p = folders.find((x) => x.id === f.parentId), depth = 0; p && depth < 100; p = folders.find((x) => x.id === p!.parentId), depth++) parts.unshift(p.name);
  return parts.join(' / ');
}

