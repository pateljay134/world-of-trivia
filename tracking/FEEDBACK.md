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
