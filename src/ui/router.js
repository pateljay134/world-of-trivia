// Hash routes (#/new, #/settings ...) work the same on GitHub Pages, the local preview server and any host.

const listeners = new Set();

export function currentRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch (err) {
      return p;
    }
  });
  return { name: parts[0] || 'home', args: parts.slice(1) };
}

export function go(path) {
  const target = '#/' + path;
  if (window.location.hash === target) listeners.forEach((fn) => fn(currentRoute()));
  else window.location.hash = target;
}

export function href(path) {
  return '#/' + path;
}

export function onRoute(fn) {
  listeners.add(fn);
}

window.addEventListener('hashchange', () => listeners.forEach((fn) => fn(currentRoute())));
