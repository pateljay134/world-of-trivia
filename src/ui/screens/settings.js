import { h } from '../dom.js';
import { t } from '../strings.js';
import { state, themes, theme, setTheme, totalQuestions, APP_VERSION } from '../state.js';
import { page } from '../components/chrome.js';
import { repoURL, newIssueURL } from '../links.js';

function swatch(th) {
  const k = th.tokens;
  return h(
    'span',
    { class: 'theme-swatch', style: { background: `linear-gradient(180deg, ${k.bg}, ${k['bg-2']})`, 'border-color': k.line } },
    h(
      'span',
      { class: 'sw-tiles' },
      [100, 200, 300].map((v) =>
        h('span', { class: 'sw-tile', style: { background: k.tile, color: k['tile-text'], 'border-color': k['tile-line'] }, text: String(v) })
      )
    ),
    h('span', { class: 'sw-btn', style: { background: k.primary, color: k['primary-text'] }, text: t('home.new') })
  );
}

function themeCard(th, active) {
  return h(
    'button',
    {
      class: 'theme-card card' + (active ? ' active' : ''),
      type: 'button',
      'aria-pressed': active ? 'true' : 'false',
      onClick: () => setTheme(th.id),
    },
    swatch(th),
    h('span', { class: 'theme-name' }, h('b', { text: th.name }), active ? h('span', { class: 'tag accent', text: t('settings.current') }) : null),
    h('small', { class: 'muted', text: th.blurb })
  );
}

export function settings() {
  const current = theme();
  const n = totalQuestions();
  const topics = state.data ? Object.values(state.data.catalog.cats || {}).filter((c) => c.count > 0).length : 0;
  return page(
    h('h1', { text: t('settings.title') }),
    h(
      'section',
      { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { text: t('settings.theme') }), h('p', { class: 'muted', text: t('settings.themeHelp') })),
      h('div', { class: 'theme-grid' }, themes().map((th) => themeCard(th, th.id === current.id)))
    ),
    h(
      'section',
      { class: 'section' },
      h('h2', { text: t('settings.about') }),
      h('p', { text: t('settings.version', { v: APP_VERSION }) }),
      h('p', { class: 'muted', text: n ? t('settings.questions.some', { n, c: topics }) : t('settings.questions.zero') }),
      h(
        'div',
        { class: 'row-actions' },
        h('a', { class: 'btn', href: repoURL(), target: '_blank', rel: 'noopener' }, t('settings.source')),
        h('a', { class: 'btn', href: newIssueURL({ template: 'question-problem.yml' }), target: '_blank', rel: 'noopener' }, t('settings.report'))
      )
    )
  );
}
