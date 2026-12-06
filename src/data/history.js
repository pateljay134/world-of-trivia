// Which questions this device has shown, so a new game can prefer ones the players have not seen. One record,
// { [questionId]: [timesShown, lastShownDay] }, under the key 'shown' in the 'history' store.

const STORE = 'history';
const KEY = 'shown';

// A clean copy: only well-formed entries, each in a fresh array.
function copy(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  Object.keys(value).forEach((id) => {
    const entry = value[id];
    if (Array.isArray(entry) && typeof entry[0] === 'number' && typeof entry[1] === 'number') {
      out[id] = [entry[0], entry[1]];
    }
  });
  return out;
}

export function createHistory(store) {
  let shown = {};
  let loading = null;

  const all = () => copy(shown);

  function load() {
    if (!loading) {
      loading = store.get(STORE, KEY).then(
        (value) => {
          shown = copy(value);
        },
        () => {},
      );
    }
    return loading.then(all);
  }

  // Every change waits for the first read, so a write never replaces history that was not loaded yet. A question
  // listed twice in one call counts once.
  async function markShown(ids, day) {
    await load();
    if (!Array.isArray(ids) || typeof day !== 'number' || !isFinite(day)) return false;
    new Set(ids).forEach((id) => {
      if (typeof id !== 'string' || !id) return;
      const times = Object.prototype.hasOwnProperty.call(shown, id) ? shown[id][0] : 0;
      shown[id] = [times + 1, day];
    });
    return store.set(STORE, KEY, shown);
  }

  async function resetAll() {
    await load();
    shown = {};
    return store.del(STORE, KEY);
  }

  // Question ids look like 'tel-0042', so a category's code plus '-' starts each of its ids.
  async function resetCategory(code) {
    await load();
    if (typeof code !== 'string' || !code) return false;
    const head = `${code}-`;
    Object.keys(shown).forEach((id) => {
      if (id.startsWith(head)) delete shown[id];
    });
    return store.set(STORE, KEY, shown);
  }

  return { load, all, markShown, resetAll, resetCategory };
}
