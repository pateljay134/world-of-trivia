// Save format versions. Each future change to the save format adds one upgrade step here, so an old save always
// opens; a save from a newer page is refused with a clear message rather than misread.

export const CURRENT_SCHEMA = 1;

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
  // Format 1 is the first one, so there is nothing to upgrade yet.
  return obj;
}
