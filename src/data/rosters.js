// Saved team line-ups, so a group can start the next game with the same teams, colours and players. A roster is
// { id, name, updated, teams: [{ name, color, players: [names] }] }, kept in the 'rosters' store under its id.

import { newestFirst } from './order.js';

const STORE = 'rosters';

function isRoster(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.id === 'string' && value.id !== '' &&
    Array.isArray(value.teams);
}

export function createRosters(store) {
  return {
    list: () => store.getAll(STORE).then((rosters) => rosters.filter(isRoster).sort(newestFirst)),
    save: (roster) => (isRoster(roster) ? store.set(STORE, roster.id, roster) : Promise.resolve(false)),
    remove: (id) => store.del(STORE, id),
  };
}
