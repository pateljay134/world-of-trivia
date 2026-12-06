---
name: grow-bank
description: Add new verified questions to the World of Trivia bank, or recheck dated and reported ones. Use when asked to grow the bank, add questions to a topic, run the question pipeline, or recheck questions.
---

# Grow the question bank

The pipeline writes candidates with sources, checks them with separate blind, fact and quality agents (with planted
errors to test the checkers), repairs fixable ones once, re-fetches every quote, and only then merges questions into
`bank/`. Rules for content: `docs/content-guide.md`. Steps in detail: `docs/pipeline.md`.

## Steps

1. Log the ask in `tracking/FEATURE_REQUESTS.md` if it is new.
2. See what each topic needs: `node tools/bank.mjs stats`.
3. Plan the run (12 tasks at most, 12 questions per task at most). Run ids are `YYYY-MM-DD-<word>`. `--fresh` adds
   pointers to recent films (Wikipedia's yearly film lists for each language) and last month's most-read Wikipedia
   pages, so runs keep finding new material:
   ```sh
   node tools/bank.mjs plan --run 2026-12-06-wave2 --fresh \
     --task festivals-india:new:10 --task cricket:new:10 \
     [--task cricket:rework:10 --seeds ../world-of-trivia-scratch/reference-seeds.json] \
     --concurrency 3
   ```
4. Launch the run by path, so the arguments are not pasted:
   `Workflow({ scriptPath: "<repo>/.runs-raw/<run>/grow-bank.run.js" })`. On this Mac keep the total number of agents
   running at once (all workflows together) at 5 or fewer.
5. When it finishes, save the workflow's returned JSON to `.runs-raw/<run>/result.json`.
6. Ingest from the run's journal (the transcript directory is printed when the workflow starts):
   `node tools/bank.mjs ingest --run <run> --journal <transcript dir>/journal.jsonl --result .runs-raw/<run>/result.json`
7. Re-fetch every quote: `node tools/quotes.mjs --run <run>`. Then `node tools/fame.mjs --run <run>` and look at every
   question it flags as rated easier than its answer's fame allows.
8. Read the review page with `npm run dev` running: http://127.0.0.1:8787/__review/<run>
9. Merge and rebuild:
   ```sh
   node tools/bank.mjs merge --run <run>
   npm run pack && npm run build && npm test && npm run validate && npm run check
   ```
10. Commit (the message ends with the Copilot trailer) and push with `tools/push.sh`.

## Never

- Edit question text in `bank/` by hand (the verify hash breaks and validation rejects it).
- Commit `.runs-raw/` (it holds rejected text and reference seeds).
- Put an email address in any request; the User-Agent is `WorldOfTriviaBot/1.0 (+https://github.com/pateljay134/world-of-trivia)`.
