# World of Trivia: rules for working in this repo

These rules apply to every session and every subagent working here.

## What this repo is

A trivia party game served by GitHub Pages at https://pateljay134.github.io/world-of-trivia/. `index.html` is built
from `src/`; the page loads everything else from `data/` with relative paths. Decisions and their reasons are in
`tracking/DECISIONS.md`.

## Rules

1. **Log every ask first.** Before working on a request or feedback, add it to `tracking/FEATURE_REQUESTS.md` or
   `tracking/FEEDBACK.md` with the date, the exact words and a status. Move notes from `tracking/inbox.md` into those
   files at the start of each session. Mark an item done only after Jay confirms it on the live page.
2. **No unverified question ships.** Questions enter `bank/` only through the pipeline in `docs/pipeline.md`. Never
   edit question text in `bank/` by hand: the verify hash breaks and `npm run validate` rejects the question.
3. **Before each commit:** `npm run build`, `npm run pack`, `npm test`, `npm run validate` and `npm run check`.
4. **Commits:** author and committer `Jay Patel <pateljay134@gmail.com>` (set in this repo's git config). Every commit
   message ends with `Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>`.
5. **Pushing:** use `tools/push.sh` only. It pushes as pateljay134 through a one-off credential helper and refuses
   commits with another email or without the trailer. Run other `gh` commands with
   `GH_TOKEN=$(gh auth token --user pateljay134)`; never switch gh's active account. Changes go straight to `main`
   until Jay asks for a check before each push.
6. **Fetching pages:** `curl -sL` with the User-Agent
   `WorldOfTriviaBot/1.0 (+https://github.com/pateljay134/world-of-trivia)`. Never put a personal email in any
   request. Agents never open a browser.
7. **Pipeline limits:** at most 5 agents at once and at most 5 tool calls per turn per agent. Agents return text or
   structured output and never write files.
8. **Page safety:** data text goes into the page through `textContent` only, icons only through
   `<img src="data:...">`, and the page talks to no host but its own.
9. **Writing:** plain words, no em dashes, numbers instead of adjectives. Interface text lives in `src/ui/strings.js`.
