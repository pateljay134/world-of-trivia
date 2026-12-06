// Save format versions. Each future change to the save format adds one upgrade step here, so an old save always
// opens; a save from a newer page is refused with a clear message rather than misread.

export const CURRENT_SCHEMA = 3;

export function migrate(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('This saved game is empty or is not a game.');
  }
  const schema = obj.schema;
  if (typeof schema !== 'number' || !Number.isInteger(schema) || schema < 1) {
    throw new Error('This saved game has no format version, so it cannot be read.');
  }
  if (schema > CURRENT_SCHEMA) {
    throw new Error(
      `This game was saved by a newer version of World of Trivia (save format ${schema}; this page reads format ` +
        `${CURRENT_SCHEMA}). Reload the page to get the newest version, then open the file again.`
    );
  }
  let save = obj;
  // 1 to 2: steals became one try for the team that answered first. Games saved before that keep every team's try.
  if (save.schema === 1) {
    save = Object.assign({}, save, { schema: 2 });
    if (save.config && typeof save.config === 'object' && save.config.rules && typeof save.config.rules === 'object') {
      save.config = Object.assign({}, save.config, { rules: Object.assign({ stealOnce: false }, save.config.rules) });
    }
  }
  // 2 to 3: a column can pool several topics (config.columns). Older games have none. Pages before this change refuse
  // a format 3 save with the "newer version" message instead of failing on a column id they do not know.
  if (save.schema === 2) {
    save = Object.assign({}, save, { schema: 3 });
    if (save.config && typeof save.config === 'object') save.config = Object.assign({ columns: {} }, save.config);
  }
  return save;
}
