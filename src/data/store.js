// Device storage for question packs, saved games, rosters, question history and preferences. openStore() uses
// IndexedDB, then localStorage, then memory, so the game also runs in private windows and where storage is blocked.
// Values are kept as JSON text. No method throws or rejects: a failed write resolves false and a failed read
// resolves undefined (or an empty list).

export const STORES = ['packs', 'saves', 'rosters', 'history', 'prefs'];

const DB_NAME = 'world-of-trivia';
const DB_VERSION = 1;
// Some Safari releases leave indexedDB.open() unanswered; after this long the page moves on to localStorage.
const OPEN_TIMEOUT_MS = 4000;
const PROBE_KEY = '__probe__';
const PLAYER_STORES = ['saves', 'rosters', 'history'];

function toText(value) {
  try {
    const text = JSON.stringify(value);
    return typeof text === 'string' ? text : undefined;
  } catch (err) {
    return undefined;
  }
}

function fromText(text) {
  if (typeof text !== 'string') return undefined;
  try {
    return JSON.parse(text);
  } catch (err) {
    return undefined;
  }
}

// Calls fn and settles with its result, or with the fallback when it throws or rejects.
function attempt(fn, fallback) {
  try {
    return Promise.resolve(fn()).catch(() => fallback);
  } catch (err) {
    return Promise.resolve(fallback);
  }
}

const byKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

// Turns a backend's raw text operations (sync or async, free to throw) into a Store. Keys are sorted the way
// IndexedDB sorts strings, so every backend lists records in the same order.
function makeStore(kind, raw) {
  const known = (store) => STORES.includes(store);
  const valid = (store, key) => known(store) && typeof key === 'string';
  const entries = (store) => attempt(() => Promise.resolve(raw.entries(store)).then((list) => list.sort(byKey)), []);
  return {
    kind,
    get(store, key) {
      if (!valid(store, key)) return Promise.resolve(undefined);
      return attempt(() => Promise.resolve(raw.get(store, key)).then(fromText), undefined);
    },
    set(store, key, value) {
      const text = toText(value);
      if (!valid(store, key) || text === undefined) return Promise.resolve(false);
      return attempt(() => Promise.resolve(raw.set(store, key, text)).then(() => true), false);
    },
    del(store, key) {
      if (!valid(store, key)) return Promise.resolve(false);
      return attempt(() => Promise.resolve(raw.del(store, key)).then(() => true), false);
    },
    keys(store) {
      if (!known(store)) return Promise.resolve([]);
      return entries(store).then((list) => list.map((entry) => entry[0]));
    },
    getAll(store) {
      if (!known(store)) return Promise.resolve([]);
      return entries(store).then((list) => list.map((entry) => fromText(entry[1])).filter((v) => v !== undefined));
    },
  };
}

export function memoryStore() {
  const data = {};
  STORES.forEach((name) => {
    data[name] = new Map();
  });
  return makeStore('mem', {
    get: (store, key) => data[store].get(key),
    set: (store, key, text) => data[store].set(key, text),
    del: (store, key) => data[store].delete(key),
    entries: (store) => Array.from(data[store]),
  });
}

// Keys look like 'wot.saves/s-abc-1234'. The slash keeps them apart from keys the page writes directly, such as
// 'wot.prefs.v1' and 'wot.active'.
export function webStorageStore(storage, prefix = 'wot.') {
  const name = (store, key) => `${prefix}${store}/${key}`;
  return makeStore('ls', {
    get: (store, key) => storage.getItem(name(store, key)),
    set: (store, key, text) => storage.setItem(name(store, key), text),
    del: (store, key) => storage.removeItem(name(store, key)),
    entries(store) {
      const head = name(store, '');
      const list = [];
      for (let i = 0; i < storage.length; i += 1) {
        const full = storage.key(i);
        if (typeof full === 'string' && full.startsWith(head)) {
          list.push([full.slice(head.length), storage.getItem(full)]);
        }
      }
      return list;
    },
  });
}

function settle(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbBackend(db) {
  const objects = (store, mode) => db.transaction(store, mode).objectStore(store);
  // A write counts only once its transaction completes, so one the browser aborts later (quota) reports false.
  const write = (store, change) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      change(tx.objectStore(store));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  return makeStore('idb', {
    get: (store, key) => settle(objects(store, 'readonly').get(key)),
    set: (store, key, text) => write(store, (objectStore) => objectStore.put(text, key)),
    del: (store, key) => write(store, (objectStore) => objectStore.delete(key)),
    entries: (store) =>
      new Promise((resolve, reject) => {
        const list = [];
        const req = objects(store, 'readonly').openCursor();
        req.onsuccess = () => {
          try {
            const cursor = req.result;
            if (!cursor) {
              resolve(list);
              return;
            }
            list.push([cursor.key, cursor.value]);
            cursor.continue();
          } catch (err) {
            reject(err);
          }
        };
        req.onerror = () => reject(req.error);
      }),
  });
}

// Opens the 'world-of-trivia' database, version 1, with one object store per name in STORES. Resolves to a Store,
// or to undefined when IndexedDB is missing, fails, is blocked or does not answer in time.
export function idbStore(indexedDBFactory) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (db) => {
      if (done) {
        // An open that succeeds after the page gave up on it is closed again.
        if (db) db.close();
        return;
      }
      done = true;
      clearTimeout(timer);
      if (db) {
        // Lets another tab upgrade the database instead of blocking it; calls in this tab then report failure.
        db.onversionchange = () => db.close();
      }
      resolve(db ? idbBackend(db) : undefined);
    };
    let req;
    try {
      req = indexedDBFactory.open(DB_NAME, DB_VERSION);
    } catch (err) {
      finish(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      STORES.forEach((name) => {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      });
    };
    req.onsuccess = () => finish(req.result);
    req.onerror = () => finish(null);
    req.onblocked = () => finish(null);
    timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
  });
}

function browserObject(name) {
  try {
    return typeof window === 'undefined' ? undefined : window[name];
  } catch (err) {
    // Reading window.localStorage throws when the browser blocks site data.
    return undefined;
  }
}

// A backend is used when it can write, or when it already holds the player's own records: a full disk should still
// let old games load.
async function usable(store) {
  if (await store.set('prefs', PROBE_KEY, 1)) {
    await store.del('prefs', PROBE_KEY);
    return true;
  }
  for (const name of PLAYER_STORES) {
    if ((await store.keys(name)).length) return true;
  }
  return false;
}

export async function openStore() {
  const factory = browserObject('indexedDB');
  if (factory) {
    const idb = await idbStore(factory);
    if (idb && (await usable(idb))) return idb;
  }
  const storage = browserObject('localStorage');
  if (storage) {
    const ls = webStorageStore(storage);
    if (await usable(ls)) return ls;
  }
  return memoryStore();
}
