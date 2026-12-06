// Board columns from picked topics (Jay's request #26). A section (data/categories.json) groups topics such as the 13
// film topics under Indian Cinema; a column can pool a section's topics, and its questions then come from any of them.
// Pure functions, shared by the custom setup and the quick starts, and tested in test/core/columns.test.mjs.

export const MIN_COLUMNS = 3;
export const MAX_COLUMNS = 6;

// A column pooling a section's topics (all of them, or the ones picked). Its id is the section's.
export function sectionColumn(section, topics) {
  return { name: section.name, art: section.art, color: section.color, ink: section.ink, section: section.id, topics: (topics || section.topics).slice() };
}

// The game's columns from the picked topic ids, in the order of the sections and their topics:
// - with 3 or more sections picked, each section with 2 or more picked topics is one pooled column, and a section with
//   one picked topic shows that topic;
// - with fewer sections, every picked topic is its own column (Jay's example: 7 of the film topics and nothing else).
// Topics in no section are always their own columns. Returns { ids, columns } for config.rounds and config.columns.
export function boardColumns(picked, sections) {
  const chosen = new Set(picked);
  const groups = sections.map((s) => ({ s, topics: s.topics.filter((id) => chosen.has(id)) })).filter((g) => g.topics.length);
  const inSections = new Set(sections.reduce((all, s) => all.concat(s.topics), []));
  const loose = picked.filter((id) => !inSections.has(id));
  if (groups.length < MIN_COLUMNS) return { ids: groups.reduce((all, g) => all.concat(g.topics), []).concat(loose), columns: {} };
  const columns = {};
  const ids = groups.map((g) => {
    if (g.topics.length === 1) return g.topics[0];
    columns[g.s.id] = sectionColumn(g.s, g.topics);
    return g.s.id;
  });
  return { ids: ids.concat(loose), columns };
}

// The columns of round i. With 6 or fewer, every round has all of them, starting one place later each round so the
// boards differ; with more, each round takes the next 6, taking turns through the list.
export function roundColumns(ids, i) {
  const n = ids.length;
  if (!n) return [];
  const k = Math.min(MAX_COLUMNS, n);
  const start = n <= MAX_COLUMNS ? i % n : (i * k) % n;
  return Array.from({ length: k }, (_, j) => ids[(start + j) % n]);
}
