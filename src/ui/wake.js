// Keeps the screen on during a game (TVs and laptops dim after a few idle minutes) with the Screen Wake Lock API.
// The browser drops the lock whenever the page is hidden, so it is asked for again when the page comes back.
// Where the API is missing or the request is refused, both calls quietly do nothing.

let wanted = false;
let lock = null;
let pending = null;

function supported() {
  return (
    typeof document !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.wakeLock) &&
    typeof navigator.wakeLock.request === 'function'
  );
}

function drop(sentinel) {
  try {
    const p = sentinel.release();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (err) {
    // Already released.
  }
}

function acquire() {
  if (lock) return Promise.resolve(true);
  if (pending) return pending;
  if (!wanted || document.visibilityState !== 'visible') return Promise.resolve(false);
  let request;
  try {
    request = navigator.wakeLock.request('screen');
  } catch (err) {
    return Promise.resolve(false);
  }
  pending = Promise.resolve(request).then(
    (sentinel) => {
      pending = null;
      // releaseAwake() may have run while the request was waiting.
      if (!wanted) {
        drop(sentinel);
        return false;
      }
      lock = sentinel;
      sentinel.addEventListener('release', () => {
        if (lock === sentinel) lock = null;
      });
      return true;
    },
    () => {
      pending = null;
      return false;
    }
  );
  return pending;
}

function onVisibility() {
  if (wanted && document.visibilityState === 'visible') acquire();
}

// Resolves to true while the screen is held awake; never rejects.
export function keepAwake() {
  if (!supported()) return Promise.resolve(false);
  if (!wanted) {
    wanted = true;
    document.addEventListener('visibilitychange', onVisibility);
  }
  return acquire();
}

export function releaseAwake() {
  if (wanted) {
    wanted = false;
    document.removeEventListener('visibilitychange', onVisibility);
  }
  const current = lock;
  lock = null;
  if (current) drop(current);
}
