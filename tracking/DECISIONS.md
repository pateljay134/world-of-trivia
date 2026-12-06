# Decisions

Decisions about World of Trivia, with the date and the reason.

## Jay's decisions, 2026-12-05

| Decision | Detail |
|---|---|
| Name | World of Trivia, repo `pateljay134/world-of-trivia`, play link https://pateljay134.github.io/world-of-trivia/ |
| Public from day one | The repo and GitHub Pages went live at the start so the real link can be watched while it is built. |
| Shipping | Changes go straight to `main` (no pull requests), pushed as they are built, until Jay asks for a check before each push. |
| Earlier Diwali game's questions | Used only as seeds: reworded, corrected, moved to the right category and verified like new questions. No credit, and no code, art or category names copied. |
| Tracking | Requests, feedback and question-run reports live in this repo and are public. |
| Themes | General styles only, nothing tied to events or festivals. The game is complete with the default theme. |
| Pipeline permissions | A project-only allowlist for read-only `curl`, `textutil` and the repo's node tools. |

## Design decisions, 2026-12-05

| Decision | Reason |
|---|---|
| One page (`index.html`) built from `src/` modules with esbuild, inline CSS and JS | One request, and an update reaches every player at once. The code stays readable in `src/`. |
| Data loaded with relative paths from the same Pages site | Everything comes from the repo; forks read their own data; no GitHub API (60 requests an hour per IP). |
| `bank/` (full records with sources) separate from `data/packs/` (what players download) | Players never download evidence, which keeps files small; the evidence stays public in the repo. |
| A question ships only with `verify.status: verified` and a matching text hash | A hand edit after verification holds the question back until it is checked again. |
| Icons shown as `<img src="data:...">` with theme colours swapped in | An SVG inside `<img>` cannot run code, whatever the data says. |
| Content-Security-Policy with the script's hash, `connect-src 'self'` | The page can only run its own script and only talk to its own site. |
| IndexedDB first, then localStorage, then memory | IndexedDB holds the most; the fallbacks keep the game playable in private windows. |
| No exact box-office figures, no lyric lines, no fixed event dates | Those facts are disputed, copyrighted or go stale. |

## Game rule defaults chosen while building, 2026-12-05 (open for Jay's review)

These are defaults or engine rules picked during the build. Any of them can change on request.

| Rule | Current choice |
|---|---|
| Question timer | 30 seconds for quick starts unless a quick start says otherwise; custom games offer off, 30, 45 or 60 seconds (45 preselected) |
| Who answers | Only the team whose turn it is (Jay, feedback #8) |
| Steals | Off (Jay, feedback #8): on one shared screen the answer is already showing when a steal would start, so another team could just read it. Games saved earlier keep their steal rules. Custom setup no longer offers steals or "last right answer picks" turns, which only made sense with steals |
| Double tiles | Hidden, never in the top row, at most one per column |
| Final question topic | "Pick for me" draws from the game's own topics, preferring questions this device has not seen |
| Final wagers | Changed by Jay (feedback #5): a whole number from 1 up to the team's score; right adds it, wrong takes it away; a team on 0 or less sits the final out |
| Newer questions | Within unseen questions, the newest batch is twice as likely to be picked |

## Topics, targets and difficulty, 2026-12-05

From Jay's asks #22 to #25 in `FEATURE_REQUESTS.md`.

- **49 topics in eight groups.** New: tennis, badminton, chess, table tennis, hockey, football, kabaddi and kho kho,
  athletics, traditional games, famous Indians, Indian scientists, business and startups, ads and jingles, Bengali and
  Marathi cinema, Indian TV, cartoons and comics, classical music and dance, indie, pop and folk, states and cities,
  monuments, nature and wildlife, ISRO, languages and words, books and writers, art and crafts. "Sports Beyond
  Cricket" became "Olympics & More" (India at multi-sport games and every sport without its own topic).
- **Targets.** At least 150 verified questions per topic (30 per level). The biggest topics go to 300 to 500:
  cricket and New Bollywood 500; Bollywood 90s and 2000s 400; Bollywood Retro, tennis, football, food, India GK,
  history, famous Indians, Indian TV, film songs, Telugu and Tamil cinema 300.
- **Order of work.** First every topic gets enough questions to play without sample cards (3 per level), then all
  topics grow together towards 50, then 150, then the big ones.
- **Difficulty.** Every question has a level from 1 to 5 by how many people in a mixed Indian family room would know
  it (1: about 80%, 2: 60%, 3: 35 to 50%, 4: 15 to 30%, 5: 5 to 15%). The board's rows follow the levels, so bigger
  tiles are harder. Easy is levels 1 to 3, Medium 2 to 4, Hard 3 to 5, Mixed 1 to 5; custom games offer all four.
  The writer sets the level and a separate quality checker re-rates it; its level wins when the two differ by one,
  and a bigger gap sends the question back for repair.
- **Other quiz material** (KBC, TV and college quizzes, quiz sites) is used like the friend's questions: for ideas
  only. Each idea is rewritten, re-sourced and verified like a new question, near copies are rejected, and the
  collected material stays out of the public repo. Sites are fetched only where robots.txt and their terms allow.
- **Merging runs.** After the calibration run, which Jay reviewed first, a run merges once every automated gate passes
  (canaries caught, quotes found again on their cited pages, `validate --strict`) and Claude has read its accepted
  questions. Each run keeps a review page (`npm run dev`, then `/__review/<run>`) and a report in `.runs-raw/`;
  Jay spot-checks any of them, and a reported question is retired.

## Bulk question runs, 2026-12-06 (Jay, request #27)

- **Two sources for dates and awards.** A date, year or award in a question counts as checked twice when the cited
  Wikipedia article and the subject's Wikidata entry agree; code compares them and drops the question on any
  mismatch. Records, firsts, "only" claims and superlatives still need a source outside Wikipedia, so bulk runs leave
  them out. Reason: agents browsing for outside sources drove the cost. Wave 4 used 131M tokens for its 106 accepted
  questions, 1.24M each, counting every API call once.
- **Models and effort.** Every stage runs on Opus 5.5 (Jay: "If opus is best for such thing, sure we can keep opus").
  The checker, which is the quality gate, runs at max effort, the writer at high and the blind solver at medium.
- **Stopped runs keep their finished questions.** `tools/replay.mjs` re-runs a stopped run's workflow script against
  the agent results it saved. Questions that finished every check are kept; a question whose recheck never finished is
  left out. Jay kept wave 5's 77 finished questions this way.
