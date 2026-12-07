# Game engine and data contract

The interfaces between the game modules. `src/core/` is pure (no DOM, no storage, runs in Node tests);
`src/data/` talks to browser storage and the network; `src/ui/` renders.

## Packs and questions (input)

`packs` is `{ [catId]: PackQuestion[] }`, loaded from `data/packs/<catId>.json`:

```js
PackQuestion = {
  id: 'tel-0042', tier: 1..5, format: 'qa'|'emoji'|'quote'|'translate'|'plot'|'mcq',
  q: string, a: string, alt: string[], hint: string, note: string, subjects: string[], added: 'YYYY-MM-DD',
  options?: string[], asOf?: 'YYYY-MM', recheckBy?: 'YYYY-MM-DD', src?: url
}
```

`history` is `{ [questionId]: [timesShown, lastShownDay] }`, where a day number is `Math.floor(epochMs / 86400000)`.

## Game config

```js
Config = {
  seed: uint32,
  theme: 'classic',
  screen: 'shared' | 'host',            // shared: everyone sees the screen; host: only the host does
  rounds: [{ name, cats: columnId[3..6], rows: 3..5, range: [lo, hi] (tiers, lo < hi), mult: 1..5, doubles: 0..2 }],
  final: { on: boolean, cat: columnId | 'auto' },
  columns: { [columnId]: { name, art, color, ink, section, topics: catId[] } },   // pooled columns, see below
  rules: {
    timer: { open: 0|30|45|60, swap: 30, hint: 15 },   // open: 0 turns the timer off
    hintFactor: 0.5,          // a hint multiplies the tile value (also for steals)
    swapsPerTile: 1,          // 0..3
    steal: 0,                 // 0 = no steals (default since feedback #8), 0.5 = half, 1 = full value
    stealOnce: true,          // only the team that answered first may steal, once; false (saves before format 2): every team may try
    stealPenalty: false,      // a wrong steal costs the steal value
    negative: false,          // a wrong answer by the picking team costs the tile value
    turns: 'rotate' | 'winner',
    doubleMode: 'x2',
    finalFloor: 'zero' | 'top' // zero (default): wager up to the team's score; top (older saves): a team at 0 or below may still wager up to the highest tile value of the last round
  }
}
```

`rules.js` exports `DEFAULT_RULES` and `normalizeConfig(partial)` (fills defaults, clamps ranges).

A round's column id is a topic id, or the id of a pooled column in `columns` (Jay's request #26). A pooled column
shows a section's name, icon and colours, and its questions come from any of its `topics`. `topicsOf(config, id)`
gives a column's topics. Sections live in `data/categories.json` (`sections: [{ id, group, name, art, color, ink,
topics }]`, every topic in exactly one; `tools/bank.mjs` checks them). A quick start may name a section in a round; the
session turns it into a pooled column with all of the section's topics. A round has 2 to 6 columns. In custom setup
each round has 2 to 5 categories (Jay's request #30, feedback #21 and #23): a category is a section with the topics picked
inside it, one column on the board. `pickedColumns` (`src/core/columns.js`) turns them into config ids: one topic gives
its own id, a section its id, and a different choice of the same section's topics in another round gets
`<section>-2`, `<section>-3`.

Row to tier: row `i` of `rows` maps to `round(lo + i * (hi - lo) / (rows - 1))`. Row points: `(i + 1) * 100 * mult`.
All awarded values are rounded to the nearest 50, with a minimum of 50 when the unrounded value is above 0.

## Save (one game)

```js
Save = {
  kind: 'world-of-trivia-save', schema: 3, id: 's-<base36 time>-<4 chars>', name: string,
  created: ISO, updated: ISO, app: version, dataVersion: catalog version or '',
  status: 'active' | 'finished',
  config: Config,
  teams: [{ id: 't1', name, color, players: [{ id: 'p1', name }] }],     // 2..8 teams
  boards: [{ cats: columnId[], cells: qid[col][row], doubles: [[col,row]], fallback: [[col,row]] }],
  finalQ: qid | null,
  questions: { [qid]: { cat, tier, format, q, a, alt, hint, note, options?, asOf? } },   // snapshot of every question used; cat is the question's own topic, also under a pooled column
  events: Event[]
}
```

The snapshot means a saved game keeps working even after the bank changes. Format 2 added one steal per tile
(`stealOnce`); format 3 added `config.columns`. `migrate.js` upgrades older saves, and a page that reads an older format
refuses a newer save with a "newer version" message.

## Events

Every change to a game is an event appended to `save.events`; the state is rebuilt by replaying them. All events
carry `at` (epoch ms), set by the caller.

| Event | Allowed when | Effect |
|---|---|---|
| `{t:'open', r, c, row}` | phase `board`, tile not done | phase `question`, current tile set |
| `{t:'hint'}` | question asked, not revealed, no hint yet | value multiplied by `hintFactor` |
| `{t:'swap', q}` | question asked, not revealed, swaps left; `q` is the replacement id chosen by `select.pickSwap` | current question replaced |
| `{t:'close'}` | question asked, not revealed | back to `board`, tile stays open |
| `{t:'reveal'}` | question asked | answer shown |
| `{t:'mark', team, ok}` | revealed, team not yet marked | scores the team (see Scoring) |
| `{t:'nobody'}` | revealed | tile done, no winner |
| `{t:'credit', team, player}` | any time | adds a correct answer to a player's tally |
| `{t:'adjust', team, delta, note}` | any time | score changed by `delta` |
| `{t:'team.rename', team, name}` | any time | |
| `{t:'round.next'}` | phase `board` or `roundEnd` | next round, or the final, or results |
| `{t:'final.wager', team, amount}` | final stage `wagers` | wager set; refused unless a whole number from 1 to `maxWager` |
| `{t:'final.ask'}` | final stage `wagers` | stage `question` |
| `{t:'final.reveal'}` | final stage `question` | stage `revealed` |
| `{t:'final.mark', team, ok}` | final stage `revealed` | |
| `{t:'final.apply'}` | final stage `revealed` | wagers applied, phase `results` |
| `{t:'end'}` | any time | phase `results`, save status `finished` |
| `{t:'pause'}` / `{t:'resume'}` | any time / when paused | `paused` flag |

`engine.apply(save, event)` returns `{ save, state }` with a new save (events are never mutated in place) or
`{ error }` when the event is not allowed. `engine.undo(save)` removes the last event that changed the game
(not `pause`/`resume`) and returns `{ save, state }`, or `{ error }` when there is nothing to undo.

Details settled while building the engine:

- Every event needs a finite `at`.
- A swap carries the replacement question: `{t:'swap', q, question}` (a pack question or snapshot). The engine adds
  its snapshot to `save.questions` and keeps only `{t, q, at}` in the log. A swap clears a hint taken on the old
  question.
- The first mark on a tile must be the picking team; with `steal: 0` the tile ends when the picking team is wrong.
- While paused only `resume` is allowed. Reveal happens once per tile; `hint` needs hint text.
- `save.status` is `finished` whenever the derived phase is `results` (undoing out of results makes it `active`).
- `State.names` holds team names after `team.rename` events; `standings` and `summarize` read it.
- `buildBoards` warnings are codes for the interface to word: `no-pack`, `empty` (the tile starts done),
  `borrowed` (another tier filled the cell), `no-final`.
- Defaults: `timer.open` 30 seconds; doubles never sit in the top row; an `auto` final draws from the game's own
  topics, preferring unseen tier 4-5 questions.

## State (derived)

```js
State = {
  phase: 'board' | 'question' | 'roundEnd' | 'final' | 'results',
  paused: boolean,
  round: index,
  scores: { [teamId]: number },
  turn: teamId,                         // team picking the next tile
  tiles: { ['r:c:row']: { done: boolean, qid, winner: teamId | null } },
  current: null | { r, c, row, qid, double, hinted, swaps, revealed, marks: { [teamId]: boolean }, value },
  final: null | { stage: 'wagers' | 'question' | 'revealed', qid, wagers: { [teamId]: number }, marks: {} },
  shown: qid[],                         // every question shown, in order, for device history
  players: { [playerId]: correctCount },
  tilesLeft: number                     // in the current round
}
```

## Scoring

- Tile value `v`: row points, doubled on a double tile, then multiplied by `hintFactor` if a hint was taken.
- The first team marked on a tile is the picking team (`turn`). Right: `+v`. Wrong: `-v` only when `negative` is on.
- Every later mark is a steal: right `+round50(v * steal)`, wrong `-round50(v * steal)` only when `stealPenalty` is on.
  With `steal: 0`, only the picking team may be marked.
- A tile is done on the first right mark, on `nobody`, or when every team has been marked wrong.
- Turn after a done tile: `rotate` passes to the next team in order; `winner` gives the turn to the team that got it
  right (unchanged if nobody did).
- Final: each team with something to wager bets a whole number from 1 to `maxWager(score, floor)`, where
  `maxWager = max(score, floor, 0)` and `floor` is the highest tile value of the last round when `finalFloor` is
  `top`, else 0. With the default `zero` floor a team on 0 or less cannot wager and sits the final out. Right
  `+wager`, wrong `-wager`, unmarked `0`. Example: 1,700 points and a bet of 300 ends on 2,000 if right, 1,400 if
  wrong.
- Ranks: ties share a rank.

## Selection (`select.js`)

`buildBoards({ config, packs, history, today })` returns `{ boards, finalQ, questions }`.

For each cell (category, tier) the candidates come from that category's pack at that tier, excluding questions
whose `recheckBy` is before `today`. They are ranked in classes, and a cell takes from the best non-empty class:

1. never shown on this device and added in the last 60 days
2. never shown
3. last shown more than 180 days ago
4. shown more recently (least recently shown first)

Within classes 1 and 2, a question from a newer batch weighs twice as much. The choice uses `mulberry32(config.seed)`.
Across the whole game no subject repeats, no answer repeats (compared with `text.norm`), and no answer of four or
more characters appears inside another chosen question's text, hint or note. Cells with the fewest candidates are
filled first. A cell with no candidate borrows from the next tier (listed in `fallback`). Double tiles go in rows 2
and below, at most one per column, placed with the same seed. The final question comes from `config.final.cat`, or
with `auto` from the category with the most unseen tier 4-5 questions not already on a board.

A pooled column draws from the union of its topics' questions, and at each tier it tries a topic not yet on that
column first, so its tiles spread across its topics. Each question keeps its own topic in the snapshot, and a missing
pack is reported per topic (`no-pack`). Sample cards fill a pooled column only from the reserve, never mixed with real
questions.

`pickSwap({ save, state, packs, history, today })` returns a replacement id for the current tile under the same rules,
also excluding every question already shown in this game.

## Storage (`src/data/`)

`openStore()` resolves to `{ kind: 'idb'|'ls'|'mem', get(store, key), set(store, key, value), del(store, key),
keys(store), getAll(store) }` with stores `packs`, `saves`, `rosters`, `history`, `prefs`. It tries IndexedDB (database
`world-of-trivia`; an open that hangs for 4 seconds, a Safari bug, is given up), then localStorage (keys
`wot.<store>/<key>`), then memory, and skips a backend that cannot write. Methods return promises that never reject:
a failed `set` or `del` resolves `false`, a failed `get` resolves `undefined`, and `keys`/`getAll` resolve `[]`. Values
are stored as JSON in every backend, so reads always return copies.

- `createHistory(store)`: `{ load(), all(), markShown(ids, day), resetAll(), resetCategory(code) }`, one record
  `history/shown`.
- `createSaveStore(store, mirror)`: `{ list(summarize), load(id), put(save), remove(id), loadActive() }`. `put` also
  copies the latest active game to localStorage key `wot.active` (skipped over 100 KB), and reads take whichever copy
  is newer, so a lost IndexedDB write is recovered.
- `createRosters(store)`: `{ list(), save(roster), remove(id) }`, newest first.
- `loadBoot({ store })` and `loadPacks(catIds, catalog, { store })` keep the last copy of each data file and pack in
  the `packs` store (packs only in IndexedDB or memory, because localStorage's 5 MB is shared with saves). A file whose
  hash has not changed is not downloaded again; when the network fails the stored copies stand in and the result says
  `offline: true`.
