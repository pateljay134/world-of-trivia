// Primary groups of topics, in display order; a topic's domain decides its group (food is shown with culture). Shared
// by the screens and tools/bank.mjs, which checks every topic's domain and every section's group against this list.

export const GROUPS = [
  { id: 'film', domains: ['film'] },
  { id: 'tv', domains: ['tv'] },
  { id: 'music', domains: ['music'] },
  { id: 'sport', domains: ['sport'] },
  { id: 'people', domains: ['people'] },
  { id: 'knowledge', domains: ['knowledge'] },
  { id: 'culture', domains: ['culture', 'food'] },
  { id: 'business', domains: ['business'] },
];

export const DOMAINS = GROUPS.reduce((all, g) => all.concat(g.domains), []);

export function groupOf(domain) {
  const g = GROUPS.find((x) => x.domains.indexOf(domain) !== -1);
  return g ? g.id : 'other';
}
