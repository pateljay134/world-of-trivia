# Feedback

Feedback on what has been built, numbered, with the date, the words, what changed and the commit. An item is
**done** only after Jay confirms the fix on the live page. Statuses: open, in progress, fixed, done, declined.

## 1. Use GitHub Pages instead of other hosts and a local-only preview
- Given: 2026-12-05, on the plan
- Words: "Why cannot we use github pages to load pages from repo?"
- Change: the page loads data only from its own GitHub Pages site (the raw.githubusercontent.com and jsDelivr
  fallbacks and the `?data=` override were dropped), and the repo went public with Pages from day one.
- Status: fixed

## 2. No event themes
- Given: 2026-12-05, on the theme question
- Words: "nothing related to events or festivals. trivia should be played anywhere, anytime."
- Change: themes are general styles (Classic, Daylight, Midnight); quick starts are named by topic, not occasion.
- Status: fixed

## 3. How are answers judged and points counted?
- Given: 2026-12-05, on the live link `#/preview/bollywood-blast/1`
- Words: "when we play this page, how do we count answer is correct or wrong and count points?"
- Answer: that page was the look-only sample board, which had no scoring. The real game replaced it the same evening:
  the host presses Reveal answer, then Right or Wrong for the team that answered; Right earns the tile's points,
  a wrong answer costs nothing by default, another team can steal for half, and a hint halves the points.
- Change: old `#/preview/...` links now open that quick start's setup sheet, and the game bar has a Rules button
  that lists how the current game scores.
- Status: fixed

## 4. The live page still said "Coming soon" for Cricket after the questions were committed
- Given: 2026-12-05, on the live page
- Words: "If you committed then why does the tile still shows coming soon? ... Everyone in the internet could be
  using this site. So make sure we have right status reflected for everyone"
- Cause: the deploy for commit 18b24c4 failed. The artifact upload finished, and the deploy step, in the same job,
  asked GitHub for it 0.4 s later and found none. The live site kept the previous data. `tools/pages-check.mjs`
  caught the mismatch after the run.
- Change: upload and deploy are separate jobs in `.github/workflows/pages.yml`, as in GitHub's own Pages template.
  Every push is followed by `tools/pages-check.mjs`, and a push is reported live only after that check passes.
- Status: fixed
