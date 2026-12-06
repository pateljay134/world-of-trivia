# World of Trivia

**Play now: https://pateljay134.github.io/world-of-trivia/**

A free trivia party game for family and friends. Open the link on a TV, laptop or phone, pick a quick start or build
your own game, name your teams, and play. Nothing to install, no sign-up.

> Preview: the game is being built in the open. The whole game works today (quick starts, custom games, teams,
> scoring, hints, steals, undo, pause, saved games, the final with wagers), using sample cards until verified
> questions land. Every request and piece of feedback is tracked in [`tracking/`](tracking/).

## How a game works

- Pick a quick start (India Mix, Bollywood Blast, South Cinema Showdown, Cricket Crazy, Streaming Night, Family Easy)
  or build your own game: rounds, topics per round, board size, teams and players.
- Teams take turns choosing a tile on the board. Bigger numbers mean harder questions.
- One person hosts: reads the question aloud, reveals the answer and marks who got it.
- The game saves on the device you play on, so you can pause and carry on later.

## Questions you can check

Questions are added only through a checking pipeline (being built now, see [`docs/pipeline.md`](docs/pipeline.md)):

1. Every fact in a question, answer, hint and note is written with a source: a fetched page and a short quote.
2. A separate checker answers the question blind, without seeing the answer, to catch a second possible answer.
3. Another checker re-reads every source and confirms each claim.
4. A third checks the category, the difficulty, the hint and the wording.
5. A script re-fetches every cited page and confirms each quote is still there.

Facts that change, such as records, carry an "as of" date and are checked again later. If you spot a mistake, use
**Report a problem** in the game or [open an issue](https://github.com/pateljay134/world-of-trivia/issues/new/choose).

## Topics

50 topics so far, in eight groups, with more added over time:

- **Films:** Bollywood across the decades, famous film lines, emoji movies, film titles in English, and Telugu, Tamil,
  Malayalam, Kannada, Bengali, Marathi and Gujarati cinema.
- **TV and streaming:** Indian web series, Netflix originals, Indian TV shows, cartoons and comics.
- **Music:** film songs, classical music and dance, indie, pop and folk.
- **Sport:** cricket, tennis, badminton, chess, table tennis, hockey, football, kabaddi and kho kho, athletics,
  traditional games, and the Olympics and every other sport.
- **People:** famous Indians and Indian scientists.
- **Places, history and science:** India GK, history, states and cities, monuments, nature and wildlife, ISRO, science,
  and world geography.
- **Culture and food:** festivals, myths and epics, food, languages and words, books and writers, art and crafts.
- **Business and ads:** brands, business and startups, ads, jingles and mascots.

The target is at least 150 verified questions per topic, and 300 to 500 for the biggest (cricket, Bollywood, tennis,
football). Each topic's rules are in [`data/categories.json`](data/categories.json).

## How it is built

- `index.html` is the whole game: one page that GitHub Pages serves from this repo, built from `src/`.
- `data/` holds the topics, quick starts, themes, icons and the question packs the page downloads.
- `bank/` holds every verified question with its sources.
- `tools/` has the build, the local preview server and the question bank tools.
- Every push to `main` runs the tests and data checks before the site is published.

Run it on your machine:

```sh
npm install
npm run dev        # http://127.0.0.1:8787, rebuilds and reloads on every change
npm test
npm run validate
```

## License

Code: MIT ([LICENSE](LICENSE)). Questions, topic text and icons: CC BY-SA 4.0 ([LICENSE-DATA.md](LICENSE-DATA.md)).
