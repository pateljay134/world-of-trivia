// Page frame shared by every screen: header with the logo, main content, footer.

import { h, fromTrustedMarkup } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { repoURL, newIssueURL } from '../links.js';
import { APP_VERSION, questionCount, state } from '../state.js';

const MARK = `<svg class="logo-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
<circle class="disc" cx="32" cy="32" r="29"/>
<path class="lines" d="M5 32h54M32 3c-9 9-9 49 0 58M32 3c9 9 9 49 0 58M10 17h44M10 47h44"/>
<path class="q" d="M23.5 24.5c0-5.2 4.1-8.5 9-8.5s9 3.1 9 8c0 6.5-8.5 7-8.5 13.5v1.5"/>
<circle class="dot" cx="33" cy="47.5" r="3.4"/>
</svg>`;

export function logoMark() {
  return fromTrustedMarkup(MARK);
}

export function topbar() {
  return h(
    'header',
    { class: 'topbar' },
    h('a', { class: 'logo', href: href('') }, logoMark(), h('span', { class: 'wordmark', text: t('app.name') })),
    h(
      'nav',
      { class: 'topnav', 'aria-label': 'Main' },
      h('a', { class: 'btn ghost', href: href('saves') }, t('home.saves')),
      h('a', { class: 'btn ghost', href: href('how') }, t('nav.how')),
      h('a', { class: 'btn ghost', href: href('settings') }, t('nav.settings'))
    )
  );
}

export function footer() {
  return h(
    'footer',
    { class: 'footer' },
    h('span', { text: `${t('app.name')} ${APP_VERSION}` }),
    h('a', { href: newIssueURL({ template: 'question-problem.yml' }), target: '_blank', rel: 'noopener' }, t('footer.report')),
    h('a', { href: repoURL(), target: '_blank', rel: 'noopener' }, t('footer.source'))
  );
}

export function page(...children) {
  return h('div', { class: 'page' }, topbar(), h('main', { id: 'main', class: 'main' }, ...children), footer());
}

// Shown while any topic still plays with sample cards.
export function previewBanner() {
  if (!state.data) return null;
  const cats = state.data.categories;
  const live = cats.filter((c) => questionCount(c.id) > 0).length;
  if (live === cats.length) return null;
  const text = live ? t('preview.partial', { live, all: cats.length }) : t('preview.banner');
  return h('div', { class: 'banner', role: 'note' }, h('span', { class: 'tag accent', text: t('preview.label') }), h('p', { text }));
}

export function loadingView() {
  return h('div', { class: 'status-view', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', { text: t('loading') }));
}

export function errorView() {
  return h(
    'div',
    { class: 'status-view', role: 'alert' },
    h('h1', { text: t('error.title') }),
    h('p', { class: 'muted', text: t('error.body') }),
    state.error ? h('p', { class: 'muted small', text: String(state.error.message || state.error) }) : null,
    h('button', { class: 'btn primary', type: 'button', onClick: () => window.location.reload() }, t('error.retry'))
  );
}

// Screens call this first: it returns the loading or error view until data has arrived, else null.
export function notReady() {
  if (state.status === 'loading') return page(loadingView());
  if (state.status === 'error') return page(errorView());
  return null;
}
