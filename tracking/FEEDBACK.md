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

## 5. Final bets: from 1 up to what the team has, and no bigger numbers accepted
- Given: 2026-12-05, playing the final on the live page
- Words: "It shows up to 1000, but I can enter 1500 and no error. Also, The fun would be they can use maximum of what
  they have collected in previous rounds so they can only invest max from what they have so far. Also, wager
  usually should be like whatever they invest, if they answer wrong, that amount would be deducted from their
  current total so far so they have fear of losing. And so they should never be allowed to enter 0 because they
  won't lose anything if they lose. And if they answer right, they get whatever they put in wager on top of their
  total till last round. So example. Total after 2 round is 1700. Now I put, 300 in wager. If I answer right, I get
  300 points and make it total 2000. But if answer wrong, it makes it 1400. And I am never allowed to enter 0. So I
  at least have to enter 1."
- Change: a bet is a whole number from 1 up to the team's score. Anything else shows "Enter a whole number from 1 to
  N" and the question stays hidden until every team with points has a valid bet; the engine also refuses bad bets.
  Right adds the bet, wrong takes it away (1,700 and a bet of 300: 2,000 or 1,400). A team on 0 or less has nothing
  to bet and sits the final out. Games saved earlier keep their old limit. Browser test: `final-wager`.
- Status: fixed

## 6. Topics list: no "India first", just every topic and its status
- Given: 2026-12-05, on the home page
- Words: "on main website, we should not write like India first, and rest countries later ... We should have all
  topics we could list or over time we will keep on adding and it should just show topic and it's status so far."
- Change: the line under Topics now reads "Every topic and how many verified questions it has so far. "Coming soon"
  topics are still being checked." Each topic card already shows its count or "Coming soon".
- Status: fixed

## 7. Only one other team may steal: the one that answered first
- Given: 2026-12-05, playing a 3-team game on the live page
- Words: "now if there are 3 teams. 1st team answers wrong. It has buttons for both the next 2nd and 3rd teams to have
  answer right or wrong. But we should only have a pick on which other team would respond first to get half point
  because we should not allow both the teams to answer after that because they can copy after 1 second to say right
  answer. So only one team other should be allowed to answer to get half point."
- Change: after the picking team misses, the card asks "which team answered first?" and shows only the other teams.
  The host picks one, and only that team gets Right and Wrong. Its one try ends the tile, right or wrong. The engine
  enforces it (rule `stealOnce`, on by default). Games saved before this change keep their old rule (save format 2).
  The Rules panel and How to play say the same. Browser tests: `play-basic`, `steal-once`.
- Status: fixed

## 8. Remove steals: the answer is already revealed
- Given: 2026-12-05, playing on the live page
- Words: "we see other team got it right or wrong is after reveal answer. Should we just remove secondary team answer
  for half point because we already revealed. So probably we should remove that. Because it's hard to figure out
  who answered first between the other teams who can steal as they would only end up fighting to decide who
  answered first because how will we lock their answer after answer is revealed?"
- Change: new games have no steals. After Reveal answer, the host marks only the team whose turn it is, Right or
  Wrong, and the tile ends. The "Nobody got it" button shows only when it would differ from Wrong (with wrong-answer
  penalties on). Custom setup no longer offers steals, or "last right answer picks" turns (without steals a team that
  missed would keep the board). Games saved earlier keep the rules they were made with. Replaces the one-try steal
  from #7.
- Status: fixed

## 9. Tied teams stood at different heights on the results podium
- Given: 2026-12-05, results of a game where every team ended on 0
- Words: "If all teams have same points, why tiles show up and down?"
- Cause: podium heights came from each team's place in the list, not its rank, so three teams all ranked 1 stood
  at first, second and third heights.
- Change: a team's step follows its rank, so tied teams stand level, and every team ranked 1 to 3 is on the podium.
  The first-ranked team stands in the middle with the rest alternating left and right, so a winner stays centred
  when the teams behind it are tied. Browser tests: `podium-ties`, `podium-winner`.
- Status: fixed

## 10. Keep the repo to what the hosted trivia needs
- Given: 2026-12-05, looking at the repo
- Words: "why do we have things like this committed? runs/2026-12-05-calibration We should only have the things
  that only serves the purpose of actual hosted trivia."
- Change: question-run plans and reports, and the run log, are kept in the private local `.runs-raw/` folder and
  are no longer committed (`runs/` and `tracking/QUESTION_RUNS.md` removed). The Pages site now holds only
  `index.html` and `data/`: before, the deploy published the whole repo, so tools, tests, the question bank's
  sources and these tracking files were reachable on the live site too.
- Status: fixed

## 11. Game-styled dialogs instead of the browser's pop-ups
- Given: 2026-12-05, clicking End round on the live page
- Words: "when game we click to end like "end round", popup could have been better integrated one instead of this
  cheap chrome default one."
- Change: End round, and Rename, Delete and Import-replace in Saved games, now ask in the game's own dialog, in
  the current theme: a title, one line of detail and two buttons ("End round" / "Keep playing"). Esc or a click
  outside cancels; Delete starts on Cancel so a stray Enter cannot delete. Browser test: `dialogs`.
- Status: fixed

## 12. Each topic's icon should belong to that topic
- Given: 2026-12-05, on the home page topic list
- Words: "icons here should be related to the area or field ... Like Kannada Cinema should have icon of something
  related to iconic in Kannada, and same with like Telugu so we can have those icon as close to that category as
  possible. Sure, for a few we have to design a custom icon for those field"
- Change: 32 new icons so every topic has its own. Each regional cinema gets a landmark of its state in a film frame
  (Charminar, a gopuram, a Kathakali face, Mysore Palace, Howrah Bridge, the Gateway of India). Each sport gets its
  own equipment, and People, Knowledge, Culture, TV and Business topics get matching icons. No deities, national
  emblems, flags or maps. Each icon was checked on its topic colour at 96, 46 and 26 px; table tennis (it read as a
  magnifying glass) and Charminar (it looked like the Gateway of India when small) were redrawn once.
- Status: fixed

## 13. Emoji questions show their whole sentence in the giant emoji size
- Given: 2026-12-06, on the live page, with screenshots
- Words: "Also all of a sudden emoji movie name question has a lot more bigger text than all others. Others have question
  text like of this size"
- Change: the emoji style was applied to the whole question. Now the sentence ("Name the Hindi film:") shows at the
  normal question size and only the emoji line that ends it is large, in tiles and in the final.
- Status: fixed

## 14. Drop the "Preview" banner
- Given: 2026-12-06, on the home page
- Words: "Btw why do we have this line `Preview Verified questions are live in 49 of 50 topics so far. The other topics use
  sample cards until their questions are checked.` We might not need it at all"
- Change: the banner is gone from the home page and the quick-start sheet; each topic card still shows its question
  count or "Coming soon".
- Status: fixed

## 15. The Gujarati Cinema icon is not recognizable
- Given: 2026-12-06, on the home page topic list
- Words: "what does gujarati icon/logo represents here? Because me being gujarati could not recognize it myself."
- Then (2026-12-06), picking from dandiya sticks, a kite, garba or a Gir lion: "And you can update Gujarat Icon to
  Dandiya ... and change the icon now"
- Change: the icon showed Rani ki Vav, the stepwell at Patan, in a film frame. It now shows two crossed dandiya sticks
  with gold bands, tassels and a strike mark, in the same film frame as the other regional cinemas; checked on the
  topic colour at 96, 46 and 26 px in all three themes.
- Status: fixed

## 16. Home groups as cards that open into a tree of sections
- Given: 2026-12-06, on the local preview of the folded home groups
- Words: "Instead of row like thing for [the folded group list] can we have buttons like this <div class="cat-card">…</div>
  flex as well so we can visualize that this is about films and has it's own icon and has it's own button and upon
  clicking that button/unclicking, following sections expand like `Indian Cinema` and future other Cinemas and their
  section which can look like tree of sections to easily visualize and move around between sections by clicking them"
- Change: each primary group is a card with its own icon and counts, in the same grid as topic cards. Clicking a card
  opens its tree right below its row: the group's sections, each with its topic cards, and each section folds on its
  own; clicking the card again closes it.
- Status: fixed

## 17. No note above the home topics
- Given: 2026-12-06, on the home page
- Words: "Why do we have this note ```Every topic and how many verified questions it has so far. Open a group to see its
  sections and their topics. "Coming soon" topics are still being checked.``` Users do not need to check how many
  questions, whether they are verified or coming soon things. They can understand just by looking at it."
- Change: the note is gone, and so is the custom setup's line about topics still waiting for verified questions. The
  cards keep their counts and "Coming soon".
- Status: fixed

## 18. The final can finish with no team marked
- Given: 2026-12-06, on the final question page, with a screenshot
- Words: "On final question page, if we do not select any team as Right/Wrong, it still allows to Finish the game and
  move forward and show winner. Can we make sure we atleast have answers selected on this page before we can click
  finish the game?"
- Change: "Finish the game" stays disabled, with a line saying why, until every team in the final is marked Right or
  Wrong (teams with no points sit out and need no mark). The game engine refuses a finish with a mark missing; games
  saved before the change still open as they ended.
- Status: fixed

## 19. What is the Note button?
- Given: 2026-12-06, on the local preview, with a screenshot (first asked earlier that day: "what does this note
  button do? Why users see it? Do we not have link already for users as `Report a problem` at the bottom of the
  page? Is it not enough?")
- Words: "you still did not answer that what does this Note button is for at the bottom left corner of the page. Can
  you give me answer or remove it?"
- Change: it was a box on the local preview only (never on the live page) that saved typed notes to
  `tracking/inbox.md` for the next session. Players never saw it, and feedback comes in the chat, so it is removed.
- Status: fixed

## 20. The final's two rows in custom setup crowd each other
- Given: 2026-12-06, on custom setup, with a screenshot of "Final question with wagers" above "Final topic"
- Words: "overall looks good. But this look too overlapping so we might want to add some space"
- Change: the final's settings get their own block, with 18 px between its rows and 20 px above it, so the topic
  list's focus ring no longer runs into the On and Off buttons; both controls now start at the same line.
- Status: fixed

## 21. A whole section should count as one category, with its topics picked inside it
- Given: 2026-12-06, on custom setup, with screenshots of a round and its "+ Add topics" panel
- Words: "Each round counts it to be 3 to 6 topics. Where counter counts `Bollywood Retro` as 1 topic. But if I remove
  it and add entire `Indian Cinema`, it still counts it as 1 topic. So this is incorrect. What if i want to include
  questions from Bollywood, Retro, 90's, Emoji Movies, and Gujarati movies and want to avoid Telugu and Marathi, Tamil,
  and still want to add Cricket, Tennis, and Olympic in the same round? It would count as total topic more than 6 and
  does not allow. But if I count Indian cinema and Sports, it would allow as counting 2 topic where I might not know
  about Telugu and Tamil movies questions at all if that comes up and that's what I wanted to avoid. So we should
  basically count Films as 1 category/topic in total as long as we are adding multiple sub categories within it. And we
  can allow at max 4 such large categories while having multiple sub topics within it could be added/removed."
- Change: a round now has 2 to 4 categories. A category is a section such as Indian Cinema with the topics picked
  inside it, and it counts as one whatever is picked: Indian Cinema with Bollywood Retro, Bollywood 90s & 2000s, Emoji
  Movies and Gujarati Cinema plus Indian Sport with Cricket, Tennis and Olympics & More is a round of 2 categories, and
  its board has those 2 columns. Boards may now have 2 columns (saved games and quick starts take 2 to 6).
- Status: fixed

## 22. The add panel's folded rows hide how to add topics
- Given: 2026-12-06, on custom setup, with screenshots of the "+ Add topics" panel
- Words: "Also, when I click on `Add Topics`, it opens this dialog but it's hard to determine how to add because it shows
  up as expandable rows here so untul user clicks it, it's hard to determine how to add topics. So instead, can we apply
  same as home page that each of these section shows up as a tile in small button like tiles, when we click them, it
  opens up entire sub category topic like sections below (while all selected upon click of films), but upon clicking
  certain sub topics we can add or remove those topics from selection and then close entire film section with small
  collapse like button. Or if we click any other category like Music, it will collapse Films topics, and open Music's
  topics, all selected because we clicked Music, and then it can select or remove topic by clicking their smaller tiles
  which gets added/remove upon clicking same tiles."
- Change: "+ Add categories" shows every section as a tile, like the home page. A click on a tile adds it with all of
  its topics and opens them below it, folding the one that was open; a click on a topic leaves it out or brings it back,
  with All topics, No topics and a Close button above them. A chip's name opens its topics too.
- Status: fixed

## 23. Up to 5 categories a round
- Given: 2026-12-06, after the 2 to 4 categories change (#21)
- Words: "We can have it support at max 5 categories instead of 4"
- Change: a custom round now takes up to 5 categories; a new game still starts with 4 a round, so one more can be
  added without taking one out.
- Status: fixed
