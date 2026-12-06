# Question pipeline

How questions get into the game. The run-by-run commands are in `.claude/skills/grow-bank/SKILL.md`; the rules every
question follows are in `docs/content-guide.md`. The first run is a three-task calibration run whose accepted and
rejected questions are reviewed by hand before the full runs start.

## Files

| File | What it is |
|---|---|
| `tools/lib/grow-bank.template.js` | The research workflow: write, precheck, blind solve, fact check, quality check, repair, re-check |
| `tools/lib/bulk.template.js` | The bulk workflow: one-step writers, blind solvers and checkers working from code-built packs (see Bulk runs) |
| `tools/lib/checks.mjs` | Prechecks, the quote matcher and the accept/reject rules, shared by both workflows and the Node tools |
| `tools/lib/bulk.mjs` | Bulk runs' pack text, the conversion of cited sentences and Wikidata claims into sourced facts, the source rule for years, dates and awards, and planted errors made from real candidates |
| `tools/gen-workflows.mjs` | Builds `.claude/workflows/grow-bank.js` and `bulk.js` from their templates, the checks and the content guide |
| `pipeline/subjects.json`, `tools/subjects.mjs` | Where each topic's bulk subjects come from (Wikipedia categories, a Wikidata query, a first-sentence test), ranked by 60-day page views into `.runs-raw/subjects/<topic>.json` |
| `tools/lib/packs.mjs`, `tools/bulk.mjs` | Fact packs (an article's sentences at one revision and its Wikidata claims with English labels) and `bulk.mjs plan`, which writes a run file with its packs built in |
| `tools/replay.mjs` | Rebuilds a stopped run's result from its journal by re-running its script against the saved agent results; no agent runs again |
| `tools/run-cost.mjs` | A run's tokens per agent role and per accepted question, counting each API call once |
| `pipeline/canaries.json` | Planted wrong questions used to test the checkers; never merged |
| `tools/lib/runs.mjs` | `plan`, `ingest` and `merge` for `tools/bank.mjs` |
| `tools/quotes.mjs` | Re-fetches every cited page and confirms each quote |
| `tools/snip.mjs` | How agents read pages: prints only section headings, passages around given words, or whether an exact quote is on a given revision |
| `tools/lib/pages.mjs` | Fetching, caching (`.cache/pages/`) and text clean-up shared by `snip.mjs` and `quotes.mjs` |
| `tools/fame.mjs` | A year of Wikipedia pageviews for each accepted answer, turned into the easiest level a question about it can fairly have; flags questions rated easier than that |
| `tools/harvest.mjs` | Collects question ideas into the private seed pool `.runs-raw/seeds/`: `dyk` reads India-tagged Wikipedia "Did you know" hooks, leaves out off-limits subjects, and gives each a topic from its WikiProject tags; `route` then gives film and music hooks a topic from their article's Wikidata item (a film's original language and release year, a musician's occupation and genre) |
| `pipeline/sources.json` | Per-topic second sources that work with the page reader, and sites that refuse it; shown to writers and fact checkers |
| `.runs-raw/<run>/` | Local only, never committed: the run's plan, arguments, accepted and rejected text, quote results, `seed-outcomes.json` (which seeds it used or skipped, and why) and its report; `.runs-raw/QUESTION_RUNS.md` has one row per run |

## Steps

1. **Plan** (`node tools/bank.mjs plan --run <id>`): for each topic, how many questions each difficulty tier still
   needs, a list of subjects and angles already covered (so nothing repeats), and fresh material to draw from:
   recent film lists, completed tournaments, the month's most-read Wikipedia pages, and the least-covered subtopics.
2. **Write** (Claude Code workflow `grow-bank`): agents write about 10 candidates each. Every statement in the
   question, answer, hint and note cites a page they read with `tools/snip.mjs`, with a quote of 200 characters or
   fewer that `snip.mjs --check` has confirmed. Agents never load whole pages: in the calibration run, reading whole
   articles made fact checking 43% of all tokens.
   Seeds (ideas from other quizzes, rewritten from scratch) go to one task each. A seed already used, or turned down
   by a topic, is not offered again; see `seed-outcomes.json` above.
3. **Precheck** (plain code): required fields, the answer not leaking into the question or hint, duplicates against
   the bank, dated words ("still", "latest", "record") anchored to a year, rewritten wording for seeded questions.
4. **Blind solve**: a separate agent sees only the question and hint and answers it. A confident different answer
   means the question may have two answers.
5. **Fact check**: a separate agent re-fetches every source, confirms each quote and claim, checks that the answer
   is the only correct one, and checks the hint and note.
6. **Quality check**: a separate agent checks the topic and film-language fit, the difficulty tier, the hint, the
   wording read aloud, family safety and whether the fact can go out of date.
7. **Repair**: a question that failed on a fixable point gets one rewrite, then fresh agents check it again.
   Everything else is rejected with its reason.
8. **Planted errors**: every batch carries a few deliberately wrong questions. A checker that misses one has its
   batch re-checked; a second miss sets the batch aside. Planted questions never enter the bank.
9. **Ingest and quote check** (`bank.mjs ingest`, `tools/quotes.mjs`): accepted questions are copied by code from
   the agents' recorded outputs, never retyped, and every cited page is fetched again to confirm each quote is on
   it.
   **Fame check** (`tools/fame.mjs`): each answer's yearly Wikipedia views (English, and Hindi when there is a
   Hindi article) give the easiest level a question about it can fairly have (1,000,000 views and up: level 1;
   250,000: 2; 100,000: 3; 30,000: 4; 10,000: 5). A question rated two or more levels easier than that is looked at
   before the merge; foods, festivals, brands, ads and TV characters get one more level of room, because household
   names are seldom looked up.
10. **Merge and pack**: questions get ids, `data/packs/` and `data/catalog.json` are rebuilt, `validate --strict`
    passes, and the run's report goes to `.runs-raw/<id>/report.md` with a row in `.runs-raw/QUESTION_RUNS.md`. The
    repo gets only the verified questions.

## Bulk runs

Request #27: far more questions for far fewer tokens. Agents that browse re-send their whole transcript on every
call, and every call also carries about 43,000 tokens of fixed instructions, so wave 4 spent 131M tokens on 106
questions (1.24M each). In a bulk run every agent answers in one step with no tools, and code does the rest.

1. **Subjects and packs** (`node tools/bulk.mjs plan --run <id> --topic <topic>:<n>`): each topic's next unused
   subjects by page views, and for each a pack of numbered sentences (lead and key sections, about 5,000 characters,
   at one revision) and Wikidata claims with English labels. The pack text is the same extract `tools/quotes.mjs`
   checks quotes against.
2. **Write**: one agent per about 16 questions, from 5 subjects' packs. A topic whose subjects give one question each
   (`perSubject` in `pipeline/subjects.json`, such as film titles to translate) gets one subject per question, with
   shorter packs (`packChars`). Each fact cites a sentence id with an exact span, or a Wikidata claim id.
3. **Code checks**: every span is in its sentence; a cited sentence or claim names the answer; every year appears in
   a cited sentence and equals a cited Wikidata date, and a full date equals one exactly; an award, medal or win
   cites a Wikidata award, winner or victory claim; other numbers, records, firsts, "only", "never" and superlatives
   are left out; then the usual prechecks and duplicates across the run.
4. **Blind solve**: 40 questions per agent, question and hint only.
5. **Check**: 10 items per agent, each with its cited sentences, Wikidata claims and blind answer, plus two planted
   errors made by code from real candidates of another batch (a year moved, an answer swapped, a level moved three
   steps). The verdict has the research run's fact and quality parts, so the same accept rules apply. There is no
   repair stage: a failure is dropped, because subjects are plentiful. At max effort a checker given 20 items could
   think for more than 10 minutes before its first reply, the client gave up, and every retry did the same work (pilot,
   2026-12-06); so batches hold 10, and a batch whose checker returns nothing is checked again as two halves.
6. Then the same ingest (which converts the cited ids back with the run's `packs.json`), quote re-check, fame check,
   read-through and merge as research runs. Each record's `verify.pipeline` says which pipeline checked it.

Measure a run with `node tools/run-cost.mjs --dir <workflow transcript dir> --result <result.json>`. A transcript
writes one line per content block and repeats the call's usage on each, so a sum over lines counts most calls two
to seven times; the tool counts each message id once.

## Sources

Research runs: two independent sources for numbers, dates, records, firsts, superlatives and awards, one of them
outside Wikipedia and Wikidata. Bulk runs: a year, date or award counts as checked twice when the cited Wikipedia
sentence and the subject's Wikidata claim agree (Jay, 2026-12-06), and everything else that needs two sources is
left out. Sites that refuse automated fetches (ESPNcricinfo, Cricbuzz, olympics.com, Britannica, IMDb), fan wikis,
social media and listicles are never cited.

## Rechecks

Facts that can change carry `asOf` and `recheckBy` dates. Devices stop showing a question once its `recheckBy` date
passes. `bank.mjs due` lists questions to recheck, together with questions reported through GitHub issues.
