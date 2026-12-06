import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBoot, loadPacks } from '../../src/data/loader.js';
import { memoryStore, webStorageStore } from '../../src/data/store.js';
import { fakeFetch, fakeStorage } from './fakes.mjs';

// A small data/ folder in the shape tools/bank.mjs writes.
function repo() {
  return {
    'catalog.json': {
      schema: 1,
      preview: false,
      total: 3,
      cats: {
        tel: { count: 2, files: ['packs/tel.json'], hash: 'tel1' },
        bre: { count: 1, files: ['packs/bre.json'], hash: 'bre1' },
        cri: { count: 0, files: [], hash: null },
      },
      shared: { categories: 'cat1', editions: 'ed1', art: 'art1', themes: 'th1' },
    },
    'categories.json': { schema: 1, categories: [{ id: 'tel', code: 'tel' }, { id: 'bre', code: 'bre' }] },
    'editions.json': { schema: 1, editions: [{ id: 'india', default: true }], presets: [] },
    'art.json': { schema: 1, icons: { star: '<svg/>' } },
    'packs/tel.json': { schema: 1, cat: 'tel', count: 2, questions: [{ id: 'tel-0001' }, { id: 'tel-0002' }] },
    'packs/bre.json': { schema: 1, cat: 'bre', count: 1, questions: [{ id: 'bre-0001' }] },
  };
}

const urls = (fetchImpl) => fetchImpl.calls.map((call) => call.url).sort();

test('loadBoot asks for the catalog fresh and the other files by content hash', async () => {
  const files = repo();
  const fetchImpl = fakeFetch(files);
  const boot = await loadBoot({ fetchImpl });
  assert.deepEqual(fetchImpl.calls[0], { url: 'data/catalog.json', cache: 'no-cache' });
  assert.deepEqual(fetchImpl.calls.slice(1).map((call) => `${call.url} ${call.cache}`).sort(), [
    'data/art.json?v=art1 default',
    'data/categories.json?v=cat1 default',
    'data/editions.json?v=ed1 default',
  ]);
  assert.deepEqual(boot, {
    catalog: files['catalog.json'],
    categories: files['categories.json'].categories,
    sections: [],
    editions: files['editions.json'],
    icons: files['art.json'].icons,
    offline: false,
  });
});

test('every file is read from the site that serves the page', async () => {
  const site = 'https://pateljay134.github.io/world-of-trivia/';
  for (const base of [site, `${site}index.html?game=1`]) {
    globalThis.document = { baseURI: base };
    try {
      const fetchImpl = fakeFetch(repo());
      const boot = await loadBoot({ fetchImpl });
      await loadPacks(['tel'], boot.catalog, { fetchImpl });
      assert.equal(fetchImpl.calls.length, 5);
      assert.ok(fetchImpl.calls.every((call) => call.url.startsWith(`${site}data/`)), base);
      assert.ok(urls(fetchImpl).includes(`${site}data/packs/tel.json?v=tel1`));
    } finally {
      delete globalThis.document;
    }
  }
});

test('loadBoot keeps copies, skips unchanged files and falls back to the copies offline', async () => {
  const store = memoryStore();
  const fetchImpl = fakeFetch(repo());
  const first = await loadBoot({ store, fetchImpl });
  fetchImpl.calls.length = 0;
  assert.deepEqual(await loadBoot({ store, fetchImpl }), first);
  assert.deepEqual(urls(fetchImpl), ['data/catalog.json'], 'files whose hash has not changed are not downloaded');
  fetchImpl.offline = true;
  fetchImpl.calls.length = 0;
  assert.deepEqual(await loadBoot({ store, fetchImpl }), { ...first, offline: true });
  assert.deepEqual(urls(fetchImpl), ['data/catalog.json']);
});

test('a changed file is downloaded again and a failed one falls back to its old copy', async () => {
  const store = memoryStore();
  const files = repo();
  const fetchImpl = fakeFetch(files);
  await loadBoot({ store, fetchImpl });
  files['categories.json'] = { schema: 1, categories: [{ id: 'tel', code: 'tel' }] };
  files['catalog.json'].shared.categories = 'cat2';
  fetchImpl.calls.length = 0;
  const boot = await loadBoot({ store, fetchImpl });
  assert.deepEqual(urls(fetchImpl), ['data/catalog.json', 'data/categories.json?v=cat2']);
  assert.deepEqual(boot.categories, [{ id: 'tel', code: 'tel' }]);
  assert.equal(boot.offline, false);
  files['catalog.json'].shared.art = 'art2';
  delete files['art.json'];
  const stale = await loadBoot({ store, fetchImpl });
  assert.deepEqual(stale.icons, { star: '<svg/>' });
  assert.equal(stale.offline, true);
});

test('loadBoot fails when the network is down and no usable copy is stored', async () => {
  const fetchImpl = fakeFetch(repo());
  fetchImpl.offline = true;
  await assert.rejects(loadBoot({ fetchImpl }), /Failed to fetch/);
  await assert.rejects(loadBoot({ store: memoryStore(), fetchImpl }), /Failed to fetch/);
  const store = memoryStore();
  await store.set('packs', 'catalog', { hash: null, data: 'not a catalog' });
  await assert.rejects(loadBoot({ store, fetchImpl }), /Failed to fetch/, 'a damaged copy is not used');
});

test('loadPacks downloads by hash and serves unchanged packs from the store', async () => {
  const store = memoryStore();
  const files = repo();
  const fetchImpl = fakeFetch(files);
  const catalog = files['catalog.json'];
  const first = await loadPacks(['tel', 'bre', 'cri', 'nope', 'tel'], catalog, { store, fetchImpl });
  assert.deepEqual(first, {
    packs: { tel: [{ id: 'tel-0001' }, { id: 'tel-0002' }], bre: [{ id: 'bre-0001' }], cri: [], nope: [] },
    offline: false,
  });
  assert.deepEqual(urls(fetchImpl), ['data/packs/bre.json?v=bre1', 'data/packs/tel.json?v=tel1']);
  fetchImpl.calls.length = 0;
  assert.deepEqual(await loadPacks(['tel', 'bre'], catalog, { store, fetchImpl }), {
    packs: { tel: first.packs.tel, bre: first.packs.bre },
    offline: false,
  });
  assert.deepEqual(fetchImpl.calls, [], 'packs whose hash has not changed are not downloaded');
  files['packs/tel.json'] = { schema: 1, cat: 'tel', count: 2, questions: [{ id: 'tel-0001' }, { id: 'tel-0003' }] };
  catalog.cats.tel.hash = 'tel2';
  const updated = await loadPacks(['tel', 'bre'], catalog, { store, fetchImpl });
  assert.deepEqual(urls(fetchImpl), ['data/packs/tel.json?v=tel2']);
  assert.deepEqual(updated.packs.tel, [{ id: 'tel-0001' }, { id: 'tel-0003' }]);
});

test('offline, loadPacks uses a stored pack of any version and fails without one', async () => {
  const store = memoryStore();
  const files = repo();
  const fetchImpl = fakeFetch(files);
  const catalog = files['catalog.json'];
  await loadPacks(['tel'], catalog, { store, fetchImpl });
  catalog.cats.tel.hash = 'tel2';
  fetchImpl.offline = true;
  assert.deepEqual(await loadPacks(['tel'], catalog, { store, fetchImpl }), {
    packs: { tel: [{ id: 'tel-0001' }, { id: 'tel-0002' }] },
    offline: true,
  });
  await assert.rejects(loadPacks(['tel', 'bre'], catalog, { store, fetchImpl }), /Failed to fetch/);
});

test('a missing pack fails with its file name, and a pack split over files is joined', async () => {
  const files = repo();
  delete files['packs/bre.json'];
  files['packs/big-1.json'] = { schema: 1, questions: [{ id: 'big-0001' }] };
  files['packs/big-2.json'] = { schema: 1, questions: [{ id: 'big-0002' }] };
  const catalog = files['catalog.json'];
  catalog.cats.big = { count: 2, files: ['packs/big-1.json', 'packs/big-2.json'], hash: 'big1' };
  const fetchImpl = fakeFetch(files);
  const missing = /packs\/bre\.json\?v=bre1 could not be loaded \(HTTP 404\)/;
  await assert.rejects(loadPacks(['bre'], catalog, { fetchImpl }), missing);
  const { packs } = await loadPacks(['big'], catalog, { fetchImpl });
  assert.deepEqual(packs.big, [{ id: 'big-0001' }, { id: 'big-0002' }]);
});

test('a Web Storage store keeps the boot files but not the packs', async () => {
  const storage = fakeStorage();
  const store = webStorageStore(storage);
  const fetchImpl = fakeFetch(repo());
  const boot = await loadBoot({ store, fetchImpl });
  const kept = ['wot.packs/art', 'wot.packs/catalog', 'wot.packs/categories', 'wot.packs/editions'];
  assert.deepEqual(Array.from(storage.items.keys()).sort(), kept);
  await loadPacks(['tel'], boot.catalog, { store, fetchImpl });
  fetchImpl.calls.length = 0;
  await loadPacks(['tel'], boot.catalog, { store, fetchImpl });
  assert.deepEqual(urls(fetchImpl), ['data/packs/tel.json?v=tel1']);
  assert.deepEqual(Array.from(storage.items.keys()).sort(), kept);
});
