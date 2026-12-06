# Hosting

- **Where:** GitHub Pages, https://pateljay134.github.io/world-of-trivia/, published from `main` by
  `.github/workflows/pages.yml`. The workflow runs the tests, data validation and the page-freshness check first, so
  a broken push never reaches the live site. GitHub's soft limit of 10 Pages builds an hour does not apply to sites
  published by a workflow.
- **What the site holds:** only `index.html` and `data/`. The deploy copies those two into the site, so code, tools,
  tests, the question bank with its sources, and the tracking files stay in the repo and are never served.
- **What players load:** `index.html` (the whole game, about 40 KB), then `data/catalog.json`,
  `data/categories.json`, `data/editions.json`, `data/art.json`, and one pack per topic in the game. All paths are
  relative, so the site only ever talks to itself, and a fork's site reads the fork's data.
- **Caching:** Pages answers with a 10-minute cache. The catalog is always revalidated; every other file carries the
  catalog's content hash in its URL, so a changed file is fetched again and an unchanged one comes from the cache.
- **After each deploy:** `node tools/pages-check.mjs` compares the live files with the commit byte for byte and loads
  the page in headless Chrome.
- **Locally:** `npm run dev` serves the repo the same way at http://127.0.0.1:8787, rebuilds on every change and
  reloads the page. Its Note box saves feedback to `tracking/inbox.md`.
