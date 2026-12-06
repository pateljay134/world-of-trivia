// Links back to the repo. On GitHub Pages the owner and repo come from the address, so a fork links to itself.

const HOME_REPO = 'https://github.com/pateljay134/world-of-trivia';

export function repoURL() {
  const host = window.location.hostname;
  const first = window.location.pathname.split('/').filter(Boolean)[0];
  if (host.endsWith('.github.io') && first) {
    return `https://github.com/${host.slice(0, -'.github.io'.length)}/${first}`;
  }
  return HOME_REPO;
}

export function newIssueURL({ template, title, fields } = {}) {
  const params = new URLSearchParams();
  if (template) params.set('template', template);
  if (title) params.set('title', title);
  for (const [k, v] of Object.entries(fields || {})) params.set(k, v);
  const query = params.toString();
  return `${repoURL()}/issues/new${query ? '?' + query : ''}`;
}
