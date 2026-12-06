import { h } from '../dom.js';
import { href } from '../router.js';
import { t } from '../strings.js';
import { page } from '../components/chrome.js';

export function how() {
  const steps = [1, 2, 3, 4, 5, 6, 7].map((n) => h('li', { class: 'how-step' }, h('span', { class: 'how-num', text: String(n) }), h('p', { text: t('how.' + n) })));
  return page(
    h('h1', { text: t('how.title') }),
    h('ol', { class: 'how-list' }, steps),
    h('div', { class: 'row-actions' }, h('a', { class: 'btn primary big', href: href('new') }, t('home.new')))
  );
}
