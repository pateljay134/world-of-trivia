// Device storage, opened once at boot: question history, saved games and team rosters.

import { openStore } from '../data/store.js';
import { createHistory } from '../data/history.js';
import { createSaveStore } from '../data/saveStore.js';
import { createRosters } from '../data/rosters.js';

export const services = { store: null, history: null, saves: null, rosters: null };

export async function openServices() {
  const store = await openStore();
  let mirror = null;
  try {
    mirror = store.kind === 'idb' ? window.localStorage : null;
  } catch (err) {
    mirror = null;
  }
  services.store = store;
  services.history = createHistory(store);
  services.saves = createSaveStore(store, mirror);
  services.rosters = createRosters(store);
  await services.history.load();
  return services;
}
