export interface StoredMediaEntry {
  type: "image" | "video";
  mime: string;
  blob: Blob;
  size: number;
}

const DB_NAME = "adscope-media";
const STORE_NAME = "media";

let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function runTx<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  return openMediaDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const req = fn(tx.objectStore(STORE_NAME));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
      }),
  );
}

const mediaKey = (adId: string, index: number) => `${adId}:${index}`;

export const MediaVault = {
  async put(adId: string, index: number, entry: StoredMediaEntry): Promise<void> {
    await runTx("readwrite", (s) => s.put(entry, mediaKey(adId, index)));
  },

  async get(adId: string, index: number): Promise<StoredMediaEntry | undefined> {
    return runTx<StoredMediaEntry>("readonly", (s) => s.get(mediaKey(adId, index)));
  },

  async all(adId: string, count: number): Promise<StoredMediaEntry[]> {
    const out: StoredMediaEntry[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const rec = await MediaVault.get(adId, i);
        if (rec) out.push(rec);
      } catch {
        // ignore missing slot
      }
    }
    return out;
  },

  async remove(adId: string, count = 8): Promise<void> {
    for (let i = 0; i < count; i++) {
      try {
        await runTx("readwrite", (s) => s.delete(mediaKey(adId, i)));
      } catch {
        // ignore
      }
    }
  },
};
