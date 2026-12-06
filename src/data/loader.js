// Loads the game's data from this repo's data/ folder. Paths are relative to the page, so the live site reads
// from its own GitHub Pages deploy and a fork's site reads from the fork. No other host is ever contacted.

const DATA_ROOT = new URL('data/', document.baseURI);

async function getJSON(path, { fresh = false } = {}) {
  const res = await fetch(new URL(path, DATA_ROOT), { cache: fresh ? 'no-cache' : 'default' });
  if (!res.ok) throw new Error(`${path} could not be loaded (HTTP ${res.status})`);
  return res.json();
}

// The catalog is always revalidated; the other files carry its content hash in the URL so a changed file is
// fetched again and an unchanged one comes from the browser cache.
export async function loadBoot() {
  const catalog = await getJSON('catalog.json', { fresh: true });
  const v = (name) => {
    const hash = catalog.shared && catalog.shared[name];
    return hash ? `?v=${encodeURIComponent(hash)}` : '';
  };
  const [categories, editions, art] = await Promise.all([
    getJSON('categories.json' + v('categories')),
    getJSON('editions.json' + v('editions')),
    getJSON('art.json' + v('art')),
  ]);
  return { catalog, categories: categories.categories, editions, icons: art.icons };
}

// Loads one category's question pack (only categories with verified questions have one).
export async function loadPack(catId, catalog) {
  const entry = catalog.cats && catalog.cats[catId];
  if (!entry || !entry.files || !entry.files.length) return [];
  const packs = await Promise.all(entry.files.map((file) => getJSON(`${file}?v=${encodeURIComponent(entry.hash)}`)));
  return packs.flatMap((p) => p.questions);
}
