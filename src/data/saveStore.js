// Saved games, one record per game in the 'saves' store under save.id. put() also copies the latest active game to
// Web Storage under 'wot.active'. That write is finished before put() returns, so the game survives a tab closed
// before its IndexedDB write completed; load(), list() and loadActive() use whichever copy is newer.

import { newestFirst } from './order.js';

const STORE = 'saves';
const MIRROR_KEY = 'wot.active';
const MIRROR_LIMIT = 100 * 1024;

function isSave(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.id === 'string' && value.id !== '';
}

// True when a is a newer copy than b, or b is missing. Equal stamps keep b, the store's copy.
function newer(a, b) {
  return !b || newestFirst(a, b) < 0;
}

export function createSaveStore(store, mirror) {
  function readMirror() {
    if (!mirror) return undefined;
    try {
      const save = JSON.parse(mirror.getItem(MIRROR_KEY));
      return isSave(save) ? save : undefined;
    } catch (err) {
      return undefined;
    }
  }

  function dropMirror(id) {
    const copy = readMirror();
    if (!copy || copy.id !== id) return;
    try {
      mirror.removeItem(MIRROR_KEY);
    } catch (err) {
      // Blocked storage; the store's newer copy still wins over this one.
    }
  }

  function copyToMirror(save) {
    if (!mirror) return;
    if (save.status !== 'active') {
      dropMirror(save.id);
      return;
    }
    try {
      const text = JSON.stringify(save);
      if (text.length <= MIRROR_LIMIT) mirror.setItem(MIRROR_KEY, text);
    } catch (err) {
      // Full or blocked storage: the copy in the store still counts.
    }
  }

  // Every stored save, with the mirror's copy in place of an older or missing one.
  async function all() {
    const saves = (await store.getAll(STORE)).filter(isSave);
    const copy = readMirror();
    if (copy) {
      const i = saves.findIndex((save) => save.id === copy.id);
      if (i < 0) saves.push(copy);
      else if (newer(copy, saves[i])) saves[i] = copy;
    }
    return saves;
  }

  return {
    async list(summarize) {
      const out = [];
      (await all()).sort(newestFirst).forEach((save) => {
        try {
          out.push(typeof summarize === 'function' ? summarize(save) : save);
        } catch (err) {
          // A save this version cannot summarise is left out instead of breaking the list.
        }
      });
      return out;
    },
    async load(id) {
      const stored = await store.get(STORE, id);
      const saved = isSave(stored) ? stored : undefined;
      const copy = readMirror();
      return copy && copy.id === id && newer(copy, saved) ? copy : saved;
    },
    put(save) {
      if (!isSave(save)) return Promise.resolve(false);
      copyToMirror(save);
      return store.set(STORE, save.id, save);
    },
    remove(id) {
      dropMirror(id);
      return store.del(STORE, id);
    },
    async loadActive() {
      const active = (await all()).filter((save) => save.status === 'active').sort(newestFirst);
      return active[0];
    },
  };
}
