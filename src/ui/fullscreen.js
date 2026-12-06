// Fullscreen for TVs and laptops, with the webkit-prefixed calls older Safari needs. iPhones cannot show a page
// fullscreen, so canFullscreen() is false there and the button can stay hidden.

export function canFullscreen() {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement;
  const allowed = document.fullscreenEnabled || document.webkitFullscreenEnabled;
  return Boolean(allowed && (el.requestFullscreen || el.webkitRequestFullscreen));
}

export function isFullscreen() {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen);
}

// Call it from a click or key handler. Resolves to whether the page is fullscreen afterwards; never rejects.
export function toggleFullscreen() {
  if (typeof document === 'undefined') return Promise.resolve(false);
  const leaving = isFullscreen();
  if (!leaving && !canFullscreen()) return Promise.resolve(false);
  try {
    const result = leaving ? exit() : enter();
    if (result && typeof result.then === 'function') return result.then(isFullscreen, isFullscreen);
    return changed();
  } catch (err) {
    return Promise.resolve(isFullscreen());
  }
}

function enter() {
  const el = document.documentElement;
  if (el.requestFullscreen) return el.requestFullscreen({ navigationUI: 'hide' });
  return el.webkitRequestFullscreen();
}

function exit() {
  if (document.exitFullscreen) return document.exitFullscreen();
  if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
  if (document.webkitCancelFullScreen) return document.webkitCancelFullScreen();
  return undefined;
}

// Older Safari returns nothing from these calls, so wait for the change event, or a second at most.
function changed() {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener('fullscreenchange', done);
      document.removeEventListener('webkitfullscreenchange', done);
      resolve(isFullscreen());
    };
    timer = setTimeout(done, 1000);
    document.addEventListener('fullscreenchange', done);
    document.addEventListener('webkitfullscreenchange', done);
  });
}
