import { useSyncExternalStore } from 'react';
import type { Me } from '../../shared/auth.ts';
import type { CaptureForm, DueView, Entry, EntryCreate, PerformerList, TodayView } from '../../shared/haccp/checks.ts';
import type { Lang } from '../../shared/haccp/i18n.ts';
import type { OfflineBundle, SyncResponse } from '../../shared/haccp/sync.ts';
import { ApiError, own, uploadFile, type ApiProblem } from '../lib/api.ts';
import { applyResult, backoffMs, CLOCK_WARN_MS, hasRoom, nextBatch, queueSummary, resetSending, type PhotoRef, type QueueItem } from './queue.ts';
import { decryptPin, deviceId, encryptPin, idb, putItem, queueItems } from './store.ts';

/**
 * The only door between the capture pages and the server (design.md of haccp-wave-2, §5). Reads and writes go to the
 * network first (8-second timeout); without an answer they fall back to the offline bundle and the device queue, and
 * the sync loop sends the queue later. A server answer (2xx or 4xx) is never queued: a 4xx is thrown at once.
 */

export type EntryInput = Omit<EntryCreate, 'performer'> & { note?: string; siteId?: string };
export type PerformerPin = { personId: string; pin: string };

/** `sent`: the server answered (entry for a capture, due for a skip); `queued`: kept on the device for the sync loop. */
export type SubmitResult = { state: 'sent'; entry?: Entry; due?: DueView } | { state: 'queued'; clientId: string };

/** A due of Heute with a capture or skip still waiting on this device ("wird gesendet"). */
export type QueuedDue = DueView & { queued?: boolean };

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
  /** Server minus device clock from the last sync; Heute warns above 2 minutes ("Uhr des Geräts prüfen"). */
  clockSkewMs: number | null;
  clockWarning: boolean;
  /** Oldest waiting item: older than 24 hours 'warn', older than 25 days 'alarm'. */
  banner: 'warn' | 'alarm' | null;
  /** The server answered 401: items wait until the same account signs in again. */
  signInNeeded: boolean;
  /** A new app version waits; call `applyUpdate()` ("Neue Version – neu laden"). */
  updateReady: boolean;
  sending: boolean;
}

const TIMEOUT_MS = 8000;
const BUNDLE_EVERY_MS = 15 * 60_000;
const TICK_MS = 60_000;
/** Photo key that goes into `correctiveAction.photoFileId` instead of a value (photo of a deviation). */
export const DEVIATION_PHOTO = 'correctiveAction';

const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b, i) => (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b).toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

// ---------- network ----------

/** No answer from the server (no network, timeout, gateway down): the only case that falls back or queues. */
class Offline extends ApiError {
  constructor() {
    super({ type: 'network', title: 'Keine Verbindung zum Server.', status: 0 });
  }
}
const isOffline = (err: unknown) => err instanceof Offline;

async function call<T>(path: string, init: { method?: string; body?: unknown; key?: string } = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const method = init.method ?? 'GET';
  const body = method === 'GET' ? undefined : JSON.stringify(init.body ?? {});
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, body, signal: ctl.signal, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json', 'idempotency-key': init.key ?? newId() } : {} });
  } catch {
    reachable(false);
    throw new Offline();
  } finally {
    clearTimeout(timer);
  }
  // A proxy without the app behind it is no server answer: nothing was written.
  if (res.status === 502 || res.status === 503) {
    reachable(false);
    throw new Offline();
  }
  reachable(true);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({ type: 'network', title: 'Keine Antwort vom Server.', status: res.status }));
  if (!res.ok) throw new ApiError(data as ApiProblem);
  return data as T;
}

const withTimeout = <T>(p: Promise<T>, ms = TIMEOUT_MS) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Offline()), ms))]).catch((err: unknown) => {
    if (err instanceof ApiError && [0, 502, 503].includes(err.problem.status)) throw new Offline();
    throw err;
  });

// ---------- state for the hooks ----------

let state: SyncState = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  pending: 0,
  conflicts: 0,
  lastSyncAt: null,
  oldestPendingAt: null,
  clockSkewMs: null,
  clockWarning: false,
  banner: null,
  signInNeeded: false,
  updateReady: false,
  sending: false,
};
let conflictItems: QueueItemView[] = [];
const listeners = new Set<() => void>();
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
let netOk = true;
function reachable(ok: boolean) {
  netOk = ok;
  const online = (typeof navigator === 'undefined' || navigator.onLine) && ok;
  if (online !== state.online) set({ online });
}

async function refresh() {
  const items = await queueItems().catch(() => [] as QueueItem[]);
  const s = queueSummary(items);
  conflictItems = items.filter((i) => i.state === 'conflict').map(view);
  set({ pending: s.pending, conflicts: s.conflicts, oldestPendingAt: s.oldestPendingAt, banner: s.banner });
  return items;
}

const view = (i: QueueItem): QueueItemView => ({ clientId: i.clientId, kind: i.kind, queuedAt: i.queuedAt, performedAt: i.performedAt, state: i.state, ...(i.lastError ? { lastError: i.lastError } : {}), summary: i.summary });

// ---------- account and bundle ----------

type User = { userId: string; orgId: string; station: boolean };

/** The signed-in account; remembered on the device so the queue and the bundle work without network. */
async function currentUser(): Promise<User | null> {
  try {
    const me = await call<Me>('/auth/me');
    const u = { userId: me.id, orgId: me.organization.id, station: me.station };
    await idb.put('meta', u, 'user');
    await idb.put('meta', me, 'me');
    if (state.signInNeeded) set({ signInNeeded: false });
    return u;
  } catch (err) {
    if (err instanceof ApiError && err.problem.status === 401) {
      set({ signInNeeded: true });
      return null;
    }
    if (isOffline(err)) return (await idb.get<User>('meta', 'user')) ?? null;
    throw err;
  }
}

/**
 * The account as last seen online, so the app shell can open Heute without network (`useMe` falls back to it on a
 * network error). Removed on sign-out.
 */
export async function offlineMe(): Promise<Me | null> {
  if (typeof indexedDB === 'undefined') return null;
  return (await idb.get<Me>('meta', 'me').catch(() => undefined)) ?? null;
}

let bundleAt = 0;
/** Fetches and stores the bundle of a site (Heute's site); at most once a minute. */
async function refreshBundle(siteId?: string | null) {
  if (Date.now() - bundleAt < 60_000) return;
  bundleAt = Date.now();
  try {
    const user = await currentUser();
    if (!user) return;
    const b = await call<OfflineBundle>(`/sync/bundle${siteId ? `?siteId=${siteId}` : ''}`, {}, 30_000);
    await idb.put('bundle', { ...b, fetchedAt: new Date().toISOString() }, `${user.orgId}:${b.siteId}`);
    await idb.put('meta', b.siteId, 'lastSite');
  } catch {
    bundleAt = 0; // try again on the next tick
  }
}

type StoredBundle = OfflineBundle & { fetchedAt: string };
async function bundle(siteId?: string | null): Promise<StoredBundle | null> {
  const user = await idb.get<User>('meta', 'user');
  if (!user) return null;
  const site = siteId ?? (await idb.get<string>('meta', 'lastSite'));
  return (await idb.get<StoredBundle>('bundle', `${user.orgId}:${site}`)) ?? null;
}
async function anyBundle(): Promise<StoredBundle[]> {
  const user = await idb.get<User>('meta', 'user');
  return user ? (await idb.all<StoredBundle>('bundle')).filter((b) => b.performers && b.forms) : [];
}

// ---------- reads ----------

const localDate = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Dues with a queued capture or skip show as done or skipped and `queued`, as the server will see them. */
function overlay(v: TodayView, items: QueueItem[]): TodayView {
  const mark = (d: DueView): QueuedDue => {
    const it = items.find((i) =>
      i.kind === 'skip'
        ? i.skip?.dueId === d.id
        : i.entry?.dueId
          ? i.entry.dueId === d.id
          : i.entry?.templateId === d.templateId && (i.entry.equipmentId ?? null) === d.equipmentId && i.performedAt >= d.windowStart && i.performedAt < d.windowEnd && (d.status === 'open' || d.status === 'missed'),
    );
    return it ? { ...d, status: it.kind === 'skip' ? 'skipped' : 'done', queued: true } : d;
  };
  return { ...v, dues: v.dues.map(mark), missed: v.missed.map(mark) };
}

/** The bundle's Heute (German names) with the template names of `lang` from the bundle's texts, as the server gives them. */
function named(v: TodayView, texts: StoredBundle['texts'], lang: Lang): TodayView {
  const name = (id: string, de: string) => texts[lang]?.[id]?.name ?? de;
  const due = (d: DueView): DueView => ({ ...d, templateName: name(d.templateId, d.templateName) });
  return { ...v, dues: v.dues.map(due), missed: v.missed.map(due), onDemand: v.onDemand.map((o) => ({ ...o, name: name(o.id, o.name) })) };
}

export async function loadToday(siteId?: string, lang: Lang = 'de'): Promise<TodayView & { fromBundle: boolean }> {
  start();
  const qs = new URLSearchParams({ ...(siteId ? { siteId } : {}), ...(lang !== 'de' ? { lang } : {}) });
  try {
    const v = await call<TodayView>(`/checks/today${qs.size ? `?${qs}` : ''}`);
    void refreshBundle(v.siteId);
    return { ...overlay(v, await queueItems().catch(() => [])), fromBundle: false };
  } catch (err) {
    if (!isOffline(err)) throw err;
    const b = await bundle(siteId);
    if (!b) throw err;
    const day = localDate(b.today[0]?.timeZone ?? 'Europe/Berlin');
    const base = b.today.find((t) => t.date === day) ?? b.today[0]!;
    const now = new Date().toISOString();
    // Windows that closed while offline count as missed, as the server will say.
    const late = base.dues.filter((d) => d.status === 'open' && d.windowEnd <= now).map((d) => ({ ...d, status: 'missed' as const }));
    const v: TodayView = named({ ...base, dues: base.dues.filter((d) => !(d.status === 'open' && d.windowEnd <= now)), missed: [...late, ...base.missed] }, b.texts, lang);
    return { ...overlay(v, await queueItems()), fromBundle: true };
  }
}

export async function loadCaptureForm(templateId: string, equipmentId: string | null, lang: Lang): Promise<CaptureForm & { fromBundle: boolean }> {
  start();
  const qs = new URLSearchParams({ ...(equipmentId ? { equipmentId } : {}), ...(lang !== 'de' ? { lang } : {}) });
  try {
    return { ...(await call<CaptureForm>(`/checks/templates/${templateId}${qs.size ? `?${qs}` : ''}`)), fromBundle: false };
  } catch (err) {
    if (!isOffline(err)) throw err;
    for (const b of await anyBundle()) {
      const f = b.forms.find((x) => x.templateId === templateId && (x.equipment?.id ?? null) === equipmentId);
      if (f) return { ...f, texts: lang === 'de' ? {} : (b.texts[lang]?.[templateId] ?? {}), fromBundle: true };
    }
    throw err;
  }
}

export async function loadPerformers(): Promise<PerformerList> {
  try {
    return await call<PerformerList>('/checks/performers');
  } catch (err) {
    if (!isOffline(err)) throw err;
    const b = (await bundle()) ?? (await anyBundle())[0];
    if (!b) throw err;
    return b.performers;
  }
}

// ---------- writes ----------

async function summaryOf(templateId: string, equipmentId: string | null | undefined, personId: string | undefined) {
  const bs = await anyBundle().catch(() => []);
  const form = bs.flatMap((b) => b.forms).find((f) => f.templateId === templateId);
  const due = bs.flatMap((b) => b.today.flatMap((t) => [...t.dues, ...t.missed])).find((d) => d.templateId === templateId);
  return {
    templateName: form?.templateName ?? due?.templateName ?? '',
    equipmentName: equipmentId ? (bs.flatMap((b) => b.equipment).find((e) => e.id === equipmentId)?.name ?? null) : null,
    performerName: personId ? (bs.flatMap((b) => b.performers).find((p) => p.id === personId)?.displayName ?? null) : null,
  };
}

const full = () => new ApiError({ type: 'offline-full', title: 'Speicher voll – bitte online gehen.', status: 0 });

async function enqueue(item: Omit<QueueItem, 'orgId' | 'userId' | 'state' | 'attempts' | 'performer' | 'summary' | 'photos'>, performer: PerformerPin | undefined, photos: { fieldKey: string; blob: Blob; blobId: string }[], cause: unknown) {
  const user = await idb.get<User>('meta', 'user');
  if (!user || !crypto.subtle) throw cause; // never signed in on this device, or no secure context for the PIN key
  const items = await queueItems();
  if (!hasRoom(items, photos.reduce((s, p) => s + p.blob.size, 0))) throw full();
  const refs: PhotoRef[] = [];
  for (const p of photos) {
    await idb.put('blobs', p.blob, p.blobId);
    refs.push({ fieldKey: p.fieldKey, blobId: p.blobId, bytes: p.blob.size });
  }
  await putItem({
    ...item,
    orgId: user.orgId,
    userId: user.userId,
    photos: refs,
    state: 'pending',
    attempts: 0,
    ...(performer ? { performer: { personId: performer.personId, ...(await encryptPin(performer.pin)) } } : {}),
    summary: await summaryOf(item.templateId, item.entry?.equipmentId, performer?.personId),
  });
  await refresh();
  schedule(0);
  return { state: 'queued' as const, clientId: item.clientId };
}

async function skipTemplate(dueId: string | undefined) {
  const d = (await anyBundle()).flatMap((b) => b.today.flatMap((t) => [...t.dues, ...t.missed])).find((x) => x.id === dueId);
  return d?.templateId ?? '';
}

async function upload(blob: Blob, templateId: string, blobId: string) {
  const file = new File([blob], 'foto.jpg', { type: blob.type || 'image/jpeg' });
  return (await withTimeout(uploadFile<{ id: string }>('/checks/files', file, { purpose: 'photo', templateId }, blobId))).id;
}

function withPhotos(entry: NonNullable<QueueItem['entry']>, photos: { fieldKey: string; fileId?: string }[]) {
  const values = { ...entry.values };
  let correctiveAction = entry.correctiveAction ?? null;
  for (const p of photos) {
    if (p.fieldKey === DEVIATION_PHOTO) correctiveAction = { ...(correctiveAction ?? {}), photoFileId: p.fileId };
    else values[p.fieldKey] = p.fileId;
  }
  return { ...entry, values, correctiveAction };
}

/** Network first (8 s); without an answer the entry, its photos and the encrypted PIN wait on the device. */
export async function submitEntry(input: EntryInput, opts: { performer?: PerformerPin; photos?: { fieldKey: string; blob: Blob }[] } = {}): Promise<SubmitResult> {
  start();
  const clientId = newId();
  const photos = (opts.photos ?? []).map((p) => ({ ...p, blobId: newId() }));
  const queuedAt = new Date().toISOString();
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Offline();
    const uploaded = [];
    for (const p of photos) uploaded.push({ fieldKey: p.fieldKey, fileId: await upload(p.blob, input.templateId, p.blobId) });
    const entry = await call<Entry>('/checks/entries', { method: 'POST', key: clientId, body: { ...withPhotos(input, uploaded), performer: opts.performer } });
    return { state: 'sent', entry };
  } catch (err) {
    if (!isOffline(err)) throw err;
    return enqueue({ clientId, kind: 'entry', queuedAt, performedAt: input.performedAt, templateId: input.templateId, entry: input }, opts.performer, photos, err);
  }
}

export async function submitSkip(dueId: string, reason: string, performer?: PerformerPin): Promise<SubmitResult> {
  start();
  const now = new Date().toISOString();
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Offline();
    const due = await call<DueView>(`/checks/due/${dueId}/skip`, { method: 'POST', body: { reason, performer } });
    return { state: 'sent', due };
  } catch (err) {
    if (!isOffline(err)) throw err;
    return enqueue({ clientId: newId(), kind: 'skip', queuedAt: now, performedAt: now, templateId: await skipTemplate(dueId), skip: { dueId, reason } }, performer, [], err);
  }
}

// ---------- sync loop ----------

let running: Promise<void> | null = null;
let failures = 0;
let nextTryAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function schedule(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

async function removeItem(i: QueueItem) {
  for (const p of i.photos) await idb.del('blobs', p.blobId);
  await idb.del('queue', i.clientId);
}

/** One pass: photos first, then batches of 50 by performedAt. Network or 5xx → back off 1, 2, 5, 10 minutes. */
async function pass() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  let items = await refresh();
  if (!items.length) return;
  const user = await currentUser();
  if (!user || state.signInNeeded) return;
  for (const i of items.filter((x) => x.state === 'sending')) await putItem(resetSending(i));
  items = await queueItems();
  set({ sending: true });
  try {
    for (let batch = nextBatch(items, user.userId); batch.length; batch = nextBatch(await queueItems(), user.userId)) {
      const ready: QueueItem[] = [];
      for (const it of batch) {
        try {
          for (const p of it.photos.filter((x) => !x.fileId)) {
            const blob = await idb.get<Blob>('blobs', p.blobId);
            if (!blob) throw new ApiError({ type: 'photo-missing', title: own('shell.api.photoMissing'), status: 400 });
            p.fileId = await upload(blob, it.entry!.templateId, p.blobId);
            await putItem(it);
          }
          ready.push(it);
        } catch (err) {
          if (isOffline(err) || (err instanceof ApiError && err.problem.status >= 500)) throw err;
          const p = (err as ApiError).problem;
          await putItem(applyResult(it, { status: 'conflict', code: p?.type ?? 'upload-failed', detail: p?.detail ?? p?.title })!);
        }
      }
      if (!ready.length) continue;
      for (const it of ready) await putItem({ ...it, state: 'sending' });
      const body = {
        deviceId: await deviceId(),
        deviceNow: new Date().toISOString(),
        items: await Promise.all(
          ready.map(async (it) => ({
            clientId: it.clientId,
            kind: it.kind,
            queuedAt: it.queuedAt,
            ...(it.entry ? { entry: withPhotos(it.entry, it.photos) } : {}),
            ...(it.skip ? { skip: it.skip } : {}),
            ...(it.performer ? { performer: { personId: it.performer.personId, pin: await decryptPin(it.performer) } } : {}),
          })),
        ),
      };
      let res: SyncResponse;
      try {
        res = await call<SyncResponse>('/sync/entries', { method: 'POST', body }, 30_000);
      } catch (err) {
        for (const it of ready) await putItem({ ...it, state: 'pending' });
        if (err instanceof ApiError && err.problem.status === 401) {
          set({ signInNeeded: true });
          return;
        }
        if (isOffline(err) || (err instanceof ApiError && err.problem.status >= 500)) throw err;
        // The whole request was refused (validation): every item needs a person.
        for (const it of ready) await putItem(applyResult(it, { status: 'conflict', code: (err as ApiError).problem.type, detail: (err as ApiError).problem.detail })!);
        continue;
      }
      for (const r of res.results) {
        const it = ready.find((x) => x.clientId === r.clientId);
        if (!it) continue;
        const next = applyResult(it, r);
        if (next) {
          // The PIN of a refused item stays encrypted until it is resent with a new one or discarded.
          await putItem(next);
        } else await removeItem(it);
      }
      set({ lastSyncAt: new Date().toISOString(), clockSkewMs: res.clockSkewMs, clockWarning: Math.abs(res.clockSkewMs) > CLOCK_WARN_MS });
      await idb.put('meta', state.lastSyncAt, 'lastSyncAt');
      await idb.put('meta', res.clockSkewMs, 'clockSkewMs');
    }
    failures = 0;
    nextTryAt = 0;
  } finally {
    set({ sending: false });
    await refresh();
  }
}

/** Sends the queue now (one run at a time, across tabs where Web Locks exist). */
export function syncNow(): Promise<void> {
  if (running) return running;
  const go = () =>
    pass().catch(() => {
      failures += 1;
      nextTryAt = Date.now() + backoffMs(failures);
      schedule(backoffMs(failures));
    });
  running = (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('ohaccp-sync', go) : go())
    .then(() => checkUpdate())
    .finally(() => {
      running = null;
    });
  return running;
}

let started = false;
/** Starts the loop once: on start, on `online`, every minute while items wait, the bundle every 15 minutes. */
function start() {
  if (started || typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
  started = true;
  void (async () => {
    set({ lastSyncAt: (await idb.get<string>('meta', 'lastSyncAt')) ?? null, clockSkewMs: (await idb.get<number>('meta', 'clockSkewMs')) ?? null });
    set({ clockWarning: Math.abs(state.clockSkewMs ?? 0) > CLOCK_WARN_MS });
    await refresh();
    void syncNow();
  })().catch(() => undefined);
  window.addEventListener('online', () => {
    failures = 0;
    nextTryAt = 0;
    reachable(true);
    void syncNow();
  });
  window.addEventListener('offline', () => set({ online: false }));
  setInterval(() => {
    if (state.pending > 0 && Date.now() >= nextTryAt) void syncNow();
    if (navigator.onLine && netOk && Date.now() - bundleAt >= BUNDLE_EVERY_MS) void idb.get<string>('meta', 'lastSite').then((s) => refreshBundle(s));
  }, TICK_MS);
}

// ---------- app update ----------

async function checkUpdate() {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (!reg?.waiting) return;
  if (state.pending === 0 && state.conflicts === 0) set({ updateReady: true });
}

/** "Neue Version – neu laden": lets the waiting service worker take over, then reloads. Only with an empty queue. */
export async function applyUpdate() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg?.waiting) return window.location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  reg.waiting.postMessage('ready-to-update');
}

// ---------- sign-out ----------

/**
 * Call before signing out: tries to send the queue; whatever happens, the bundle (staff names) is deleted. Returns the
 * number of items still waiting (they stay encrypted on the device for the next sign-in of the same account).
 */
export async function prepareSignOut(): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  await syncNow().catch(() => undefined);
  await idb.clear('bundle').catch(() => undefined);
  await idb.del('meta', 'lastSite').catch(() => undefined);
  await idb.del('meta', 'me').catch(() => undefined);
  return (await refresh()).filter((i) => i.state !== 'conflict').length + state.conflicts;
}

// ---------- hooks ----------

const subscribe = (l: () => void) => {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Network state, queue counts, last sync, clock warning, age banner. */
export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Queued items the server refused, with resend (new name and PIN) and discard (reason, approver at a station). */
export function useConflicts(): { items: QueueItemView[]; resend(clientId: string, performer?: PerformerPin): Promise<void>; discard(clientId: string, reason: string, approver?: PerformerPin): Promise<void> } {
  useSyncExternalStore(subscribe, () => state, () => state);
  return { items: conflictItems, resend, discard };
}

async function resend(clientId: string, performer?: PerformerPin) {
  const it = await idb.get<QueueItem>('queue', clientId);
  if (!it) return;
  const next: QueueItem = { ...it, state: 'pending', lastError: undefined };
  if (performer) {
    next.performer = { personId: performer.personId, ...(await encryptPin(performer.pin)) };
    next.summary = { ...it.summary, performerName: (await summaryOf('', null, performer.personId)).performerName };
  }
  await putItem(next);
  failures = 0;
  nextTryAt = 0;
  await refresh();
  await syncNow();
}

async function discard(clientId: string, reason: string, approver?: PerformerPin) {
  const it = await idb.get<QueueItem>('queue', clientId);
  if (!it) return;
  const summary = {
    kind: it.kind,
    templateId: it.templateId,
    equipmentId: it.entry?.equipmentId ?? null,
    performedAt: it.performedAt,
    values: it.entry?.values ?? { dueId: it.skip?.dueId, reason: it.skip?.reason },
    performerPersonId: it.performer?.personId ?? null,
  };
  await call('/sync/discarded', { method: 'POST', body: { deviceId: await deviceId(), clientId, reason, summary, ...(approver ? { approver } : {}) } });
  await removeItem(it);
  await refresh();
}

/** A fresh client id for a queued item (stable across retries once stored). */
export const newClientId = newId;
