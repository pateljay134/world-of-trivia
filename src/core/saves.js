// Saved games: new ids, the summary line for the saves list, the checks a loaded save must pass, and the file format
// for export and import. These messages can reach players, so they are plain sentences.

import { apply, derive } from './engine.js';
import { CURRENT_SCHEMA, migrate } from './migrate.js';
import { normalizeConfig } from './rules.js';
import { MIN_COLUMNS } from './columns.js';

const KIND = 'world-of-trivia-save';
const ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const ID_PATTERN = /^s-[0-9a-z]+-[0-9a-z]{4}$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isCell = (cell, cols, rows) =>
  Array.isArray(cell) && Number.isInteger(cell[0]) && Number.isInteger(cell[1]) &&
  cell[0] >= 0 && cell[0] < cols && cell[1] >= 0 && cell[1] < rows;

// 's-<time in base 36>-<4 random characters>'.
export function newSaveId(at, rnd) {
  let tail = '';
  for (let i = 0; i < 4; i++) tail += ID_CHARS[Math.min(35, Math.floor(rnd() * 36))];
  return `s-${Math.max(0, Math.floor(Number(at) || 0)).toString(36)}-${tail}`;
}

// One line for the saves list. `round` counts from 1; team names include any renames made during the game.
export function summarize(save, state) {
  const st = state || derive(save);
  const rounds = isObject(save.config) && Array.isArray(save.config.rounds) ? save.config.rounds.length : 0;
  return {
    id: save.id,
    name: save.name,
    status: save.status,
    updated: save.updated,
    round: Math.min(st.round + 1, rounds),
    rounds,
    tilesLeft: st.tilesLeft,
    teams: (Array.isArray(save.teams) ? save.teams : []).map((team) => ({
      name: (st.names && st.names[team.id]) || team.name,
      color: team.color,
      score: st.scores[team.id] || 0,
    })),
  };
}

function checkTeams(teams, problems) {
  if (!Array.isArray(teams) || teams.length < 2 || teams.length > 8) {
    problems.push('it needs 2 to 8 teams');
    return;
  }
  const teamIds = new Set();
  const playerIds = new Set();
  teams.forEach((team, i) => {
    if (!isObject(team) || typeof team.id !== 'string' || !team.id || teamIds.has(team.id)) {
      problems.push(`team ${i + 1} has a missing or repeated id`);
      return;
    }
    teamIds.add(team.id);
    if (typeof team.name !== 'string') problems.push(`team ${i + 1} has no name`);
    if (!Array.isArray(team.players)) {
      problems.push(`team ${i + 1} has no player list`);
      return;
    }
    team.players.forEach((p, j) => {
      if (!isObject(p) || typeof p.id !== 'string' || !p.id || playerIds.has(p.id)) {
        problems.push(`player ${j + 1} of team ${i + 1} has a missing or repeated id`);
      } else {
        playerIds.add(p.id);
      }
    });
  });
}

function checkBoards(boards, config, questions, problems) {
  if (!Array.isArray(boards) || boards.length !== config.rounds.length) {
    problems.push(`it should have one board for each of its ${config.rounds.length} rounds`);
    return;
  }
  boards.forEach((board, r) => {
    const round = config.rounds[r];
    const where = `the board for round ${r + 1}`;
    if (!isObject(board) || !Array.isArray(board.cats) || !Array.isArray(board.cells)) {
      problems.push(`${where} is missing`);
      return;
    }
    if (board.cats.length !== round.cats.length || board.cells.length !== round.cats.length) {
      problems.push(`${where} does not have ${round.cats.length} topics`);
      return;
    }
    board.cells.forEach((col, c) => {
      if (!Array.isArray(col) || col.length !== round.rows) {
        problems.push(`${where} does not have ${round.rows} questions in column ${c + 1}`);
        return;
      }
      col.forEach((qid) => {
        if (qid !== null && !(typeof qid === 'string' && has(questions, qid))) {
          problems.push(`${where} uses question "${String(qid)}", which is missing`);
        }
      });
    });
    ['doubles', 'fallback'].forEach((key) => {
      const list = board[key];
      if (!Array.isArray(list) || !list.every((cell) => isCell(cell, round.cats.length, round.rows))) {
        problems.push(`${where} has a broken list of ${key}`);
      }
    });
  });
}

// Replays the moves one at a time, as the page would, and reports the first one that cannot be made.
function checkEvents(save, problems) {
  let replay = Object.assign({}, save, { events: [] });
  for (let i = 0; i < save.events.length; i++) {
    const ev = save.events[i];
    const res = apply(replay, ev);
    if (res.error) {
      const type = isObject(ev) && typeof ev.t === 'string' ? ev.t : 'unknown';
      problems.push(`move ${i + 1} ("${type}") cannot be replayed: ${res.error}`);
      return;
    }
    replay = res.save;
  }
}

// Returns a list of problems in plain words; an empty list means the save can be played.
export function validateSave(save) {
  if (!isObject(save)) return ['it does not hold a saved game'];
  const problems = [];
  if (save.kind !== KIND) problems.push('it is not a World of Trivia saved game');
  if (save.schema !== CURRENT_SCHEMA) {
    problems.push(`its format version is ${String(save.schema)}, but this page reads format ${CURRENT_SCHEMA}`);
  }
  if (typeof save.id !== 'string' || !ID_PATTERN.test(save.id)) problems.push('its id is missing or has the wrong form');
  if (typeof save.name !== 'string') problems.push('its name is missing');
  ['created', 'updated'].forEach((key) => {
    if (typeof save[key] !== 'string' || Number.isNaN(Date.parse(save[key]))) {
      problems.push(`its ${key} time is missing or is not a date`);
    }
  });
  if (save.status !== 'active' && save.status !== 'finished') problems.push('its status is neither active nor finished');
  if (typeof save.app !== 'string' || typeof save.dataVersion !== 'string') {
    problems.push('its app or data version is missing');
  }

  const config = isObject(save.config) ? normalizeConfig(save.config) : null;
  if (!config) {
    problems.push('its game settings are missing');
  } else if (!config.rounds.length) {
    problems.push('it has no rounds');
  } else {
    config.rounds.forEach((round, r) => {
      if (round.cats.length < MIN_COLUMNS) problems.push(`round ${r + 1} has fewer than ${MIN_COLUMNS} topics`);
    });
  }
  checkTeams(save.teams, problems);

  const questions = isObject(save.questions) ? save.questions : null;
  if (!questions) {
    problems.push('its list of questions is missing');
  } else {
    Object.keys(questions).forEach((id) => {
      const q = questions[id];
      if (!isObject(q) || typeof q.q !== 'string' || typeof q.a !== 'string') {
        problems.push(`question "${id}" is missing its text or answer`);
      }
    });
  }
  if (config && questions) checkBoards(save.boards, config, questions, problems);
  if (save.finalQ !== null && !(typeof save.finalQ === 'string' && questions && has(questions, save.finalQ))) {
    problems.push('its final question is missing');
  }
  if (!Array.isArray(save.events)) problems.push('its list of moves is missing');
  else if (!problems.length) checkEvents(save, problems);
  return problems;
}

export function toFile(save) {
  return JSON.stringify(save, null, 2) + '\n';
}

// Parses, upgrades and checks a save file. Throws an Error whose message can be shown to the player as it is.
export function fromFile(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch (err) {
    throw new Error('This file is not a saved game: it is not valid JSON.');
  }
  if (!isObject(data) || data.kind !== KIND) throw new Error('This file is not a World of Trivia saved game.');
  const save = migrate(data);
  const problems = validateSave(save);
  if (problems.length) {
    const rest = problems.length - 1;
    const more = rest ? ` (and ${rest} more ${rest === 1 ? 'problem' : 'problems'})` : '';
    throw new Error(`This saved game cannot be opened: ${problems[0]}${more}.`);
  }
  return save;
}
