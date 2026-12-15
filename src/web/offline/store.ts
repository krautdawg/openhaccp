import type { QueueItem } from './queue.ts';

/**
 * Device storage (design.md of haccp-wave-2, §5): IndexedDB database `openhaccp` v1 with the stores bundle, queue,
 * blobs and meta; the device id and the non-extractable AES-GCM key that encrypts queued PINs.
 */

type StoreName = 'bundle' | 'queue' | 'blobs' | 'meta';
let dbp: Promise<IDBDatabase> | undefined;

function open() {
  return (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('openhaccp', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('bundle');
      db.createObjectStore('queue', { keyPath: 'clientId' });
      db.createObjectStore('blobs');
      db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbp = undefined;
      reject(req.error);
    };
  }));
}

const done = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await open()).transaction(store, mode);
  const result = await done(fn(tx.objectStore(store)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return result;
}

export const idb = {
  get: <T>(store: StoreName, key: IDBValidKey) => run<T | undefined>(store, 'readonly', (s) => s.get(key)),
  put: (store: StoreName, value: unknown, key?: IDBValidKey) => run(store, 'readwrite', (s) => s.put(value, key)),
  del: (store: StoreName, key: IDBValidKey) => run(store, 'readwrite', (s) => s.delete(key)),
  all: <T>(store: StoreName) => run<T[]>(store, 'readonly', (s) => s.getAll()),
  clear: (store: StoreName) => run(store, 'readwrite', (s) => s.clear()),
};

export const queueItems = () => idb.all<QueueItem>('queue');
export const putItem = (item: QueueItem) => idb.put('queue', item);

/** Random id of this installation, made once. */
export async function deviceId() {
  const have = await idb.get<string>('meta', 'deviceId');
  if (have) return have;
  const id = `dev-${crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  await idb.put('meta', id, 'deviceId');
  return id;
}

/** The device's AES-GCM key; IndexedDB keeps the CryptoKey object, its bytes can never be read out. */
async function deviceKey() {
  const have = await idb.get<CryptoKey>('meta', 'deviceKey');
  if (have) return have;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idb.put('meta', key, 'deviceKey');
  return key;
}

export async function encryptPin(pin: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pinCipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deviceKey(), new TextEncoder().encode(pin));
  return { pinCipher, iv };
}

export async function decryptPin(c: { pinCipher: ArrayBuffer; iv: Uint8Array }) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: c.iv as Uint8Array<ArrayBuffer> }, await deviceKey(), c.pinCipher));
}
