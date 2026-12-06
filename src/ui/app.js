// Boots the page: applies the saved theme, opens device storage, loads data from the repo, and renders the screen for
// the current route.

import { clear } from './dom.js';
import { currentRoute, onRoute } from './router.js';
import { applyTheme } from '../themes/apply.js';
import { loadBoot } from '../data/loader.js';
import { setIcons } from './art.js';
import { closeModal } from './components/modal.js';
import { SCREENS } from './screens/index.js';
import { openServices, services } from './services.js';
import { state, theme, indexData, setRenderer, setThemeOverride } from './state.js';

function render() {
  const root = document.getElementById('app');
  const route = currentRoute();
  const screen = SCREENS[route.name] || SCREENS.home;
  closeModal({ silent: true });
  const out = screen(route.args);
  const node = out && out.node ? out.node : out;
  clear(root);
  root.appendChild(node);
  root.dataset.ready = state.status === 'ready' ? '1' : '0';
  root.dataset.route = route.name;
  if (out && typeof out.afterMount === 'function') out.afterMount();
}

export async function start() {
  // ?theme=<id> shows a theme for this visit without saving it (used for screenshots and shared links).
  setThemeOverride(new URLSearchParams(window.location.search).get('theme'));
  applyTheme(theme());
  setRenderer(render);
  onRoute(() => {
    render();
    window.scrollTo(0, 0);
  });
  render();
  try {
    await openServices();
    const boot = await loadBoot({ store: services.store });
    setIcons(boot.icons);
    state.data = indexData(boot);
    state.offline = boot.offline;
    state.status = 'ready';
  } catch (err) {
    state.status = 'error';
    state.error = err;
    console.error(err);
  }
  render();
}
