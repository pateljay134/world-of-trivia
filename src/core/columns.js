// Board columns (Jay's requests #26 and #30). A section (data/categories.json) groups topics such as the 13 film topics
// under Indian Cinema; a column can pool a section's topics, and its questions then come from any of them. Pure
// functions, shared by the custom setup and the quick starts, and tested in test/core/columns.test.mjs.

// A board has 2 to 6 columns. Custom setup allows at most 5 categories a round (Jay's feedback #23); quick starts may
// have more.
export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 6;

// A column pooling a section's topics (all of them, or the ones picked). Its id is the section's.
export function sectionColumn(section, topics) {
  return { name: section.name, art: section.art, color: section.color, ink: section.ink, section: section.id, topics: (topics || section.topics).slice() };
}

// Config ids for each round's picked columns. A picked column is { section, topics }: one topic gives that topic's id;
// several give a pooled column whose id is the section's, or section-2, section-3 for a different choice of the same
// section's topics in another round. isTopic(id) says whether an id is a topic's, so a column id never takes one.
// Returns { rounds: [[id, ...], ...], columns } for config.rounds[i].cats and config.columns.
export function pickedColumns(rounds, sections, isTopic) {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const columns = {};
  const seen = {};
  const idOf = (c) => {
    if (c.topics.length === 1) return c.topics[0];
    const s = byId.get(c.section);
    const key = c.topics.slice().sort().join(' ');
    const list = seen[s.id] || (seen[s.id] = []);
    let hit = list.find((x) => x.key === key);
    if (!hit) {
      let n = list.length + 1;
      let id = n === 1 ? s.id : `${s.id}-${n}`;
      while (isTopic(id) || columns[id]) {
        n += 1;
        id = `${s.id}-${n}`;
      }
      columns[id] = sectionColumn(s, c.topics);
      hit = { key, id };
      list.push(hit);
    }
    return hit.id;
  };
  return { rounds: rounds.map((cols) => cols.map(idOf)), columns };
}
