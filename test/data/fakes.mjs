// Test doubles for the storage and loader tests: a Web Storage object that can be made to fail, a fetch that serves
// an in-memory data/ folder or goes offline, and a small IndexedDB with switchable failures.

export function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  const storage = {
    items,
    failWrites: false,
    blocked: false,
    get length() {
      guard();
      return items.size;
    },
    key(index) {
      guard();
      const keys = Array.from(items.keys());
      return index < keys.length ? keys[index] : null;
    },
    getItem(key) {
      guard();
      return items.has(key) ? items.get(key) : null;
    },
    setItem(key, value) {
      guard();
      if (storage.failWrites) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      items.set(key, String(value));
    },
    removeItem(key) {
      guard();
      items.delete(key);
    },
  };
  function guard() {
    if (storage.blocked) throw new DOMException('The operation is insecure.', 'SecurityError');
  }
  return storage;
}

// files maps paths under data/ to their JSON content; a test changes it to stand for a new deploy of the repo.
export function fakeFetch(files) {
  const fetchImpl = async (url, init) => {
    fetchImpl.calls.push({ url, cache: init && init.cache });
    if (fetchImpl.offline) throw new TypeError('Failed to fetch');
    const path = url.replace(/^.*?\bdata\//, '').split('?')[0];
    const found = Object.prototype.hasOwnProperty.call(files, path);
    const body = found ? JSON.stringify(files[path]) : 'Not Found';
    return { ok: found, status: found ? 200 : 404, json: async () => JSON.parse(body) };
  };
  fetchImpl.calls = [];
  fetchImpl.offline = false;
  return fetchImpl;
}

// open is 'ok', 'throw', 'error', 'blocked', 'blocked-then-open' or 'hang'. Events fire on a later turn of the event
// loop, as in a browser. failReads makes read requests fail; failWrites makes write transactions abort.
export function fakeIndexedDB({ open = 'ok' } = {}) {
  const stores = new Map();
  const later = (fn) => setImmediate(fn);
  const error = (name) => new DOMException(`fake ${name}`, name);
  const request = () => ({ result: undefined, error: null, onsuccess: null, onerror: null });
  const fake = { failReads: false, failWrites: false, opened: null };

  const answer = (req, compute) =>
    later(() => {
      if (fake.failReads) {
        req.error = error('UnknownError');
        if (req.onerror) req.onerror();
        return;
      }
      req.result = compute();
      if (req.onsuccess) req.onsuccess();
    });

  const db = {
    closed: false,
    onversionchange: null,
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore(name) {
      stores.set(name, new Map());
    },
    close() {
      db.closed = true;
    },
    transaction(name, mode = 'readonly') {
      if (db.closed) throw error('InvalidStateError');
      if (!stores.has(name)) throw error('NotFoundError');
      const rows = stores.get(name);
      const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
      const write = (apply) => {
        if (mode !== 'readwrite') throw error('ReadOnlyError');
        const req = request();
        later(() => {
          if (fake.failWrites) {
            tx.error = error('QuotaExceededError');
            if (tx.onabort) tx.onabort();
            return;
          }
          apply();
          if (req.onsuccess) req.onsuccess();
          if (tx.oncomplete) tx.oncomplete();
        });
        return req;
      };
      tx.objectStore = () => ({
        get(key) {
          const req = request();
          answer(req, () => rows.get(key));
          return req;
        },
        put: (value, key) => write(() => rows.set(key, value)),
        delete: (key) => write(() => rows.delete(key)),
        openCursor() {
          const req = request();
          let keys = null;
          let i = 0;
          const step = () =>
            answer(req, () => {
              if (!keys) keys = Array.from(rows.keys()).sort();
              if (i >= keys.length) return null;
              return {
                key: keys[i],
                value: rows.get(keys[i]),
                continue() {
                  i += 1;
                  step();
                },
              };
            });
          step();
          return req;
        },
      });
      return tx;
    },
  };

  fake.db = db;
  fake.storeNames = () => Array.from(stores.keys()).sort();
  fake.open = (name, version) => {
    if (open === 'throw') throw error('SecurityError');
    fake.opened = { name, version };
    const req = { ...request(), onblocked: null, onupgradeneeded: null };
    later(() => {
      if (open === 'hang') return;
      if (open === 'error') {
        req.error = error('InvalidStateError');
        if (req.onerror) req.onerror();
        return;
      }
      if (open === 'blocked' || open === 'blocked-then-open') {
        if (req.onblocked) req.onblocked();
        if (open === 'blocked') return;
      }
      req.result = db;
      if (!stores.size && req.onupgradeneeded) req.onupgradeneeded();
      if (req.onsuccess) req.onsuccess();
    });
    return req;
  };
  return fake;
}
