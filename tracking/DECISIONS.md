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
