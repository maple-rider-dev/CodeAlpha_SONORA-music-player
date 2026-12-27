/**
 * Persistence layer.
 *  - IndexedDB holds everything large or relational: tracks, audio, artwork, playlists.
 *  - LocalStorage holds small synchronous preferences only.
 *
 * Audio lives in its own object store, so listing the library never touches audio bytes.
 * If IndexedDB is blocked (some private modes), an in-memory driver keeps the app usable
 * for the session, and `storage.persistent` tells the UI to say so.
 */

const DB_NAME = 'sonora';
const DB_VERSION = 1;
const STORES = {
  tracks: { keyPath: 'id' },
  playlists: { keyPath: 'id' },
  audio: undefined,
  artwork: undefined,
  peaks: undefined,
};

export class QuotaError extends Error {
  constructor() {
    super('The browser has no storage space left for SONORA.');
    this.name = 'QuotaError';
  }
}

const isQuota = (error) => error?.name === 'QuotaExceededError' || error?.inner?.name === 'QuotaExceededError';
const toError = (error) => (isQuota(error) ? new QuotaError() : error ?? new Error('Storage transaction was aborted'));

class MemoryDriver {
  #data = Object.fromEntries(Object.keys(STORES).map((name) => [name, new Map()]));

  async get(store, key) { return this.#data[store].get(key); }

  async getAll(store) { return [...this.#data[store].values()]; }

  async write(operations) {
    for (const { store, type, key, value } of operations) {
      const map = this.#data[store];
      if (type === 'put') map.set(key ?? value.id, value);
      else if (type === 'delete') map.delete(key);
      else map.clear();
    }
  }
}

class IndexedDbDriver {
  #db;

  constructor(db) {
    this.#db = db;
    // Another tab wants to upgrade: release our connection instead of blocking it.
    db.onversionchange = () => db.close();
  }

  static open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        for (const [name, options] of Object.entries(STORES)) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, options);
        }
      };
      request.onsuccess = () => resolve(new IndexedDbDriver(request.result));
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('SONORA is open in another tab with an older version.'));
    });
  }

  #read(store, run) {
    return new Promise((resolve, reject) => {
      const request = run(this.#db.transaction(store, 'readonly').objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(toError(request.error));
    });
  }

  get(store, key) { return this.#read(store, (s) => s.get(key)); }

  getAll(store) { return this.#read(store, (s) => s.getAll()); }

  /** All operations succeed together or not at all. Resolves only once the data is committed. */
  write(operations) {
    if (!operations.length) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const names = [...new Set(operations.map((op) => op.store))];
      const tx = this.#db.transaction(names, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(toError(tx.error));
      try {
        for (const { store, type, key, value } of operations) {
          const target = tx.objectStore(store);
          if (type === 'put') {
            if (key === undefined) target.put(value);
            else target.put(value, key);
          } else if (type === 'delete') target.delete(key);
          else target.clear();
        }
      } catch (error) {
        try { tx.abort(); } catch { /* already finished */ }
        reject(toError(error));
      }
    });
  }
}

let driver = new MemoryDriver();

export const storage = {
  persistent: false,

  async open() {
    try {
      driver = await IndexedDbDriver.open();
      this.persistent = true;
    } catch (error) {
      console.warn('IndexedDB is unavailable; using memory for this session.', error);
    }
  },

  get: (store, key) => driver.get(store, key),
  getAll: (store) => driver.getAll(store),
  write: (operations) => driver.write(operations),
  put: (store, value, key) => driver.write([{ store, type: 'put', key, value }]),
  delete: (store, key) => driver.write([{ store, type: 'delete', key }]),
  clear: (...stores) => driver.write(stores.map((store) => ({ store, type: 'clear' }))),

  /** Browser-reported usage and quota. Both are estimates by design. */
  async estimate() {
    try {
      const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) ?? {};
      return { usage, quota };
    } catch {
      return { usage: 0, quota: 0 };
    }
  },

  async isProtected() {
    try { return (await navigator.storage?.persisted?.()) ?? false; } catch { return false; }
  },

  /** Ask the browser not to evict the library when the disk runs low. */
  async protect() {
    try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
  },
};

/* ---------------------------------------------------------------- Preferences */

const PREFS_KEY = 'sonora.prefs';
const DEFAULT_PREFS = {
  theme: 'midnight',
  displayName: '',
  defaultVolume: 0.8,
  autoplay: true,
  shuffle: false,
  repeat: 'off',
  visualizer: true,
  askWhereToSave: false,
  queueOpen: null, // null = decide from the window width
  songSort: 'added',
  songSortDir: 'desc',
  songView: 'list',
  demoInstalled: false,
  listenedSeconds: 0,
  session: null, // { ids, index, position, source }
};

function readPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

const values = readPrefs();

export const prefs = {
  get: (key) => values[key],
  set(key, value) {
    values[key] = value;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(values));
    } catch (error) {
      console.warn('Preferences could not be saved.', error);
    }
  },
};
