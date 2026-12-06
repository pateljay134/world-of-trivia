// Loads the game's data from this repo's data/ folder. Paths are relative to the page, so the live site reads
// from its own GitHub Pages deploy and a fork's site reads from the fork. No other host is ever contacted.
// Given a store, the device keeps its last copy of each file in the 'packs' store: a file whose hash has not changed
// is not downloaded again, and when the network fails the stored copies stand in and the result says offline: true.

const CACHE = 'packs';
const BOOT_FILES = ['categories', 'editions', 'art'];

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// What each file must hold before it is used or kept.
const VALID = {
  catalog: isObject,
  categories: (data) => isObject(data) && Array.isArray(data.categories),
  editions: isObject,
  art: (data) => isObject(data) && isObject(data.icons),
};

const version = (hash) => (hash ? `?v=${encodeURIComponent(hash)}` : '');

function dataURL(path) {
  const base = typeof document === 'undefined' ? '' : document.baseURI;
  return base ? new URL(`data/${path}`, base).href : `data/${path}`;
}

// The catalog is always revalidated; the other files carry its content hash in the URL so a changed file is
// fetched again and an unchanged one comes from the browser cache.
function getter(fetchImpl) {
  const load = fetchImpl || ((url, init) => fetch(url, init));
  return async (path, { fresh = false } = {}) => {
    const res = await load(dataURL(path), { cache: fresh ? 'no-cache' : 'default' });
    if (!res.ok) throw new Error(`${path} could not be loaded (HTTP ${res.status})`);
    return res.json();
  };
}

// One stored item, { hash, data }: the stored copy when its hash matches, else a download (kept for next time when
// keep is set), else, when the download fails, the stored copy of any version.
async function cached({ store, key, hash, valid, keep, download }) {
  const entry = store ? await store.get(CACHE, key) : undefined;
  const stored = isObject(entry) && valid(entry.data) ? entry : undefined;
  if (stored && hash && stored.hash === hash) return { data: stored.data, offline: false };
  try {
    const data = await download();
    if (!valid(data)) throw new Error(`${key} is not in the expected format`);
    // Not awaited: a slow disk should not hold up the game, and set() never rejects.
    if (store && keep) store.set(CACHE, key, { hash: hash || null, data });
    return { data, offline: false };
  } catch (err) {
    if (!stored) throw err;
    return { data: stored.data, offline: true };
  }
}

export async function loadBoot({ store, fetchImpl } = {}) {
  const get = getter(fetchImpl);
  const catalog = await cached({
    store,
    key: 'catalog',
    hash: null,
    valid: VALID.catalog,
    keep: true,
    download: () => get('catalog.json', { fresh: true }),
  });
  const shared = isObject(catalog.data.shared) ? catalog.data.shared : {};
  const files = await Promise.all(
    BOOT_FILES.map((name) =>
      cached({
        store,
        key: name,
        hash: shared[name],
        valid: VALID[name],
        keep: true,
        download: () => get(`${name}.json${version(shared[name])}`),
      }),
    ),
  );
  const [categories, editions, art] = files.map((file) => file.data);
  return {
    catalog: catalog.data,
    categories: categories.categories,
    sections: Array.isArray(categories.sections) ? categories.sections : [],
    editions,
    icons: art.icons,
    offline: catalog.offline || files.some((file) => file.offline),
  };
}

function joinQuestions(files) {
  let questions = [];
  files.forEach((file) => {
    if (!isObject(file) || !Array.isArray(file.questions)) throw new Error('a question pack has no question list');
    questions = questions.concat(file.questions);
  });
  return questions;
}

// Loads the question packs of the given categories. A category without verified questions gets an empty list.
// Rejects when a pack can be neither downloaded nor found in the store.
export async function loadPacks(catIds, catalog, { store, fetchImpl } = {}) {
  const get = getter(fetchImpl);
  const cats = (catalog && catalog.cats) || {};
  // Web Storage holds about 5 MB, shared with saved games, so packs are kept only in IndexedDB or memory; the
  // browser's HTTP cache still has them.
  const keep = Boolean(store) && store.kind !== 'ls';
  const ids = Array.isArray(catIds) ? Array.from(new Set(catIds)) : [];
  const packs = {};
  let offline = false;
  await Promise.all(
    ids.map(async (id) => {
      const entry = cats[id];
      if (!isObject(entry) || !Array.isArray(entry.files) || !entry.files.length) {
        packs[id] = [];
        return;
      }
      const pack = await cached({
        store,
        key: `pack:${id}`,
        hash: entry.hash,
        valid: Array.isArray,
        keep,
        download: () => Promise.all(entry.files.map((file) => get(file + version(entry.hash)))).then(joinQuestions),
      });
      packs[id] = pack.data;
      offline = offline || pack.offline;
    }),
  );
  return { packs, offline };
}
