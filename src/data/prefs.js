// Small per-device preferences (theme, sound). Stored in localStorage when the browser allows it; the page works
// the same without it.

const KEY = 'wot.prefs.v1';
const DEFAULTS = { theme: 'classic', sound: true };

function read() {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
  } catch (err) {
    return { ...DEFAULTS };
  }
}

export const prefs = read();

export function savePrefs() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch (err) {
    // Private windows and blocked storage land here; the choice still holds for this visit.
  }
}
