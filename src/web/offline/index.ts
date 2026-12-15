import { useEffect, useState } from 'react';
import type { CaptureForm, DueView, Entry, EntryCreate, PerformerList, TodayView } from '../../shared/haccp/checks.ts';
import type { Lang } from '../../shared/haccp/i18n.ts';
import { api, uploadFile } from '../lib/api.ts';

/**
 * The only door between the capture pages and the server (design.md of haccp-wave-2, §5). Lane W1 calls these
 * functions; lane W2 replaces the bodies with the IndexedDB queue, the bundle and the sync loop, never the signatures.
 * First version by W0: online only, straight over `api()`.
 */

export type EntryInput = Omit<EntryCreate, 'performer'> & { note?: string; siteId?: string };
export type PerformerPin = { personId: string; pin: string };

/** `sent`: the server answered (entry for a capture, due for a skip); `queued`: kept on the device for the sync loop. */
export type SubmitResult = { state: 'sent'; entry?: Entry; due?: DueView } | { state: 'queued'; clientId: string };

/** A queued item as the conflict list shows it. */
export interface QueueItemView {
  clientId: string;
  kind: 'entry' | 'skip';
  queuedAt: string;
  performedAt: string;
  state: 'pending' | 'sending' | 'conflict';
  lastError?: { code: string; detail?: string };
  summary: { templateName: string; equipmentName: string | null; performerName: string | null };
}

export interface SyncState {
  online: boolean;
  pending: number;
  conflicts: number;
  lastSyncAt: string | null;
  oldestPendingAt: string | null;
}

const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Uploads photos first, puts their file ids into the values, then records the entry. */
export async function submitEntry(input: EntryInput, opts: { performer?: PerformerPin; photos?: { fieldKey: string; blob: Blob }[] } = {}): Promise<SubmitResult> {
  const values = { ...input.values };
  for (const p of opts.photos ?? []) {
    const file = new File([p.blob], 'foto.jpg', { type: p.blob.type || 'image/jpeg' });
    const up = await uploadFile<{ id: string }>('/checks/files', file, { purpose: 'photo', templateId: input.templateId });
    values[p.fieldKey] = up.id;
  }
  const entry = await api<Entry>('/checks/entries', { method: 'POST', body: { ...input, values, performer: opts.performer } });
  return { state: 'sent', entry };
}

export async function submitSkip(dueId: string, reason: string, performer?: PerformerPin): Promise<SubmitResult> {
  const due = await api<DueView>(`/checks/due/${dueId}/skip`, { method: 'POST', body: { reason, performer } });
  return { state: 'sent', due };
}

export async function loadToday(siteId?: string): Promise<TodayView & { fromBundle: boolean }> {
  const view = await api<TodayView>(`/checks/today${siteId ? `?siteId=${siteId}` : ''}`);
  return { ...view, fromBundle: false };
}

export async function loadCaptureForm(templateId: string, equipmentId: string | null, lang: Lang): Promise<CaptureForm & { fromBundle: boolean }> {
  const qs = new URLSearchParams({ ...(equipmentId ? { equipmentId } : {}), ...(lang !== 'de' ? { lang } : {}) });
  const form = await api<CaptureForm>(`/checks/templates/${templateId}${qs.size ? `?${qs}` : ''}`);
  return { ...form, fromBundle: false };
}

export const loadPerformers = () => api<PerformerList>('/checks/performers');

/** Network state and queue counts; online-only for now, so nothing is ever pending. */
export function useSyncState(): SyncState {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return { online, pending: 0, conflicts: 0, lastSyncAt: null, oldestPendingAt: null };
}

/** Queued items the server refused; empty while capture is online-only. */
export function useConflicts(): { items: QueueItemView[]; resend(clientId: string, performer?: PerformerPin): Promise<void>; discard(clientId: string, reason: string, approver?: PerformerPin): Promise<void> } {
  return {
    items: [],
    resend: async () => {},
    discard: async () => {},
  };
}

/** A fresh client id for a queued item (stable across retries once stored). */
export const newClientId = newId;
