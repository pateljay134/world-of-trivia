# Feature requests

Every request for World of Trivia, numbered, with the date, the requester's own words and its status. An item is
**done** only after Jay confirms it on the live page. Statuses: open, planned, in progress, built, done, declined.

Personal details (local file paths) are removed from quotes.

## 1. Use the personal GitHub account
- Asked: 2026-12-05
- Words: "First make sure we are connected to my personal github account pateljay134"
- Status: done (2026-12-05: `gh` is logged in with pateljay134 as the active account; this repo commits as
  Jay Patel <pateljay134@gmail.com>)

## 2. Extensible trivia site for families, friends and events
- Asked: 2026-12-05
- Words: "make a really extensible best website like format for trivia games to play in family/friends/festival
  events like thing while targetting for multiple categories"
- Status: in progress

## 3. Fix the limits of the earlier Diwali game
- Asked: 2026-12-05
- Words: "this is very naive, small, limited questions, limited capacibilities, idea, board, question bank with
  repeated/wrong/incorrect hint examples, ability to name/edit/select teams/players, etc."
- Status: in progress (the bank is rebuilt with verified questions; see 9 and 18)

## 4. Name, edit and choose teams and players
- Asked: 2026-12-05
- Words: "ability to name/edit/select teams/players"
- Status: built for teams (2 to 8 teams, named on the quick-start sheet and in custom setup, each with its own colour). Players inside teams and saved rosters are next.

## 5. Keep South Indian films out of Bollywood
- Asked: 2026-12-05
- Words: "it is limited to bollywood (still include south indian movies incorrectly)"
- Status: planned (categories split by a film's original language; see `data/categories.json` rules)

## 6. Target by region, and mix regions and platforms
- Asked: 2026-12-05
- Words: "I want it to be extensible for world level trivia customizable and playable event, and you can target
  like you want india/bollywood etc or USA/Hollywood or India/bollywood + netflix etc"
- Status: in progress (India edition first; USA, UK and Global marked coming soon)

## 7. Many categories
- Asked: 2026-12-05
- Words: "add categories like bollywood (new/classic movies) + south Indian (*wood) + netflix + culture +festival +
  food + sports + science + .... or etc like things to start trivia with"
- Status: built (50 topics in eight groups, waves 1 to 5 and the first bulk run; see #22)

## 8. Choice of boards with art, easy for anyone
- Asked: 2026-12-05
- Words: "we can have different extensible selection of boards selection with art/creative images for all and yet
  intuative for anyone in the world to play it"
- Status: in progress (quick starts and category art; art workflow to redraw icons)

## 9. India first, then other countries
- Asked: 2026-12-05
- Words: "To start with, we can primarily target things related to Indian people to start with and then we can
  extend that to other major countries."
- Status: in progress

## 10. A public GitHub repo that gets attention
- Asked: 2026-12-05
- Words: "Make sure we create very extensive github repo called "the world of Trivia" or something creative to have
  right attension from evrryone"
- Status: built (public repo https://github.com/pateljay134/world-of-trivia, created 2026-12-05, with topics and
  issue forms)

## 11. One link, served from GitHub, all data from the repo
- Asked: 2026-12-05
- Words: "start with single html file, directly on github, with just click of a primary html file link, which runs
  against everything on github repo file details, and anyoen can use that file to start/play games"
- Status: built (https://pateljay134.github.io/world-of-trivia/ is the repo's `index.html` served by GitHub Pages)

## 12. Works on any device and keeps a local copy
- Asked: 2026-12-05
- Words: "have local stored version wherever they are playing mobile/computer/browser whatever, but their
  questions, data/things comes right from github repo so no one needs to store anything"
- Status: built for data (the device keeps its last copy of every data file and pack and uses it when the network fails); installing to the home screen comes later

## 13. Choose rounds, categories per round and boards
- Asked: 2026-12-05
- Words: "While they can select number of rounds, categories in each round, boards etc they want to play with and
  then start the game."
- Status: built (custom setup: 1 to 4 rounds, 3 to 6 topics per round, 3 to 5 questions per topic, difficulty, points, double tiles, final, teams, rules and look)

## 14. Clean, clear, generic design
- Asked: 2026-12-05
- Words: "Plan really well designed, extensible, generic yet clean, neat, clear site for people to interact and use
  it."
- Status: in progress

## 15. Save, pause and resume games
- Asked: 2026-12-05
- Words: "save version/state of their ongoing games on their local machines and play/pause/resume from that so
  players can pause and resume and continue playing. Plan for this and auto start with the implementation for
  that"
- Status: built (every move is saved on the device as it happens; pause covers the screen and stops the timer; undo; Saved games lists, continues, renames, exports, imports and deletes games)

## 16. Live page to watch while it is built
- Asked: 2026-12-05
- Words: "keep the main page you create for browser open, so i can constantly see it and provide feedbacks
  continuosuly"
- Status: built (the live link is open in Jay's Chrome and updates about a minute after each push; the local preview
  at http://127.0.0.1:8787 reloads on every change; its Note box was removed on 2026-12-06, feedback #19)

## 17. Track every request and piece of feedback in files
- Asked: 2026-12-05
- Words: "you maintain all feature request and feedbacks in separate files to track each and everything so we do
  not miss a single thing and we can extend it over time and still implenent or make fixes based on
  feedbacks/feature requests I provide."
- Status: built (this file, `FEEDBACK.md`, `DECISIONS.md`, `inbox.md`; the log of question runs is kept locally)

## 18. Only verified questions, in the right category and points tier
- Asked: 2026-12-05
- Words: "make sure all of the question answer we share are verified, correct and confirmed to have right marks
  category, do not have any unverified/wrong answer."
- Status: planned (verification pipeline; `bank.mjs validate --strict` blocks anything unverified)

## 19. New questions every run, random and rarely repeated
- Asked: 2026-12-05
- Words: "we want to run it over and over in future to keep on adding new and new questions on every sequence based
  on new details so player who play often does not get bored of same repetative questions, and questions they see
  would be random and always have something new to play with."
- Status: planned (repeatable `grow-bank` workflow; selection prefers unseen and new questions)

## 20. Themes are styles, not events
- Asked: 2026-12-05
- Words: "nothing related to events or festivals. trivia should be played anywhere, anytime. Just provide themes to
  choose from if someone needs, and background and buttons should be aligned as per that. But still it should be
  played with default themes."
- Status: built (Classic default, Daylight, Midnight; one theme switch restyles the whole page)

## 21. A GitHub Pages link that loads everything from the repo
- Asked: 2026-12-05
- Words: "user should be able to open html file directly from github repo without knowing it is running on github
  repo. It should be like github pages, which can run anywhere in the world without the need of downloading entire
  repo or any file on machine, mobile or wherever. A single html file link can be oepned anywhere which s hould be
  served directly from github and it should be directly used by anyone and all details on that page should be
  coming from my original repo which has all the data it needs."
- Status: built (the page reads `./data/` from its own Pages site and talks to no other host; checked after deploy by
  `tools/pages-check.mjs`, which compares the live files with the commit byte for byte)

## 22. Cover all of India: famous people, scientists, every sport, regional sports, every field
- Asked: 2026-12-05, after the calibration run
- Words: "make sure not just cricket but we find famous people, scientists, other sports player famous in badminton,
  tennis, chess, tabletennis and all other big/small sports India take parts in as well as regional sports, other
  fields and everything we can cover about the country."
- Status: in progress (50 topics in `data/categories.json`, all 50 with verified questions on the live page since
  2026-12-06)

## 23. At least 150 questions per topic, 100 to 500 for the big ones
- Asked: 2026-12-05, after the calibration run
- Words: "Make sure we at least have 150+ questions per category like at least 100-500 questions for cricket, or
  tennis, bollywood, the more the merrier"
- Status: in progress (603 verified questions live after 9 runs, 7 to 38 per topic; bulk runs for 50 to 400 per
  topic are being built under #27; targets in `tracking/DECISIONS.md`)

## 24. Every question marked easy, medium or hard, so games can be easy, medium or hard
- Asked: 2026-12-05, after the calibration run
- Words: "all marked through easy/medium/hard categories and level of efforts that how easily people will
  know/recognize the answer for it so we can divide game in easy/medium/hard categories. Or do you have this,
  `Teams take turns choosing a tile. Bigger numbers mean harder questions.` for harder questions then we are good
  to keep it this way as long as we know which question is hard and medium vs easy to make sure game is fair"
- Status: built (every question has a level from 1 to 5 by how many people in a family room would know it, and tile
  rows follow the levels; Custom setup offers Easy (levels 1 to 3), Medium (2 to 4), Hard (3 to 5) and Full (1 to 5))

## 25. Gather question ideas from existing quiz material (KBC, college and TV quizzes, quiz sites)
- Asked: 2026-12-05, after the calibration run
- Words: "You can refer and find thousands of websites and events like Kaun Banega Crorepati (KBC) questions and other
  such college/university/tv events etc which have India or specifc topic related trivia or question answer or
  other details as you need to collect first while you are still investigating deeper by your own with multiple
  agents."
- Later the same evening: "Not about only KBC questions ... any sites which allows to read/skim and use it for games
  and scan questions from a few pages if not all"
- Status: in progress. Ideas are used the way the friend's questions were: facts only, rewritten, re-sourced and
  verified, never copied, kept out of the public repo. Done so far: 1,691 ideas from India's Wikipedia "Did you know"
  facts (`tools/harvest.mjs dyk`). A workflow then checked 28 quiz sites' robots.txt and terms and scanned a few
  pages from each one that allows use: 492 ideas from Wikipedia's WikiProject India quiz archive, Wikiquote's
  Indian film pages and Open Trivia DB (all CC BY-SA), QB Reader and OpenTriviaQA (ideas only), and three Indian
  quiz blogs that allow reading (The Cricket Quiz, Jaldi Quizzing and Shovon Chakraborty's quizzes, 40 ideas
  each). Ruled out by their own terms or robots.txt: FunTrivia (no bots, no copying), J! Archive (no scraping),
  Free Pub Quiz (live events only, no republishing), QuizBreaker, KwizzBit, Jagran Josh, IndiaBIX, Sporcle,
  Sportstar and The Hindu, GKToday's question pages, The Trivia API, Fandom wikis. Most quiz-club blogs hold only
  event notices, or questions inside slide decks and images. KBC's questions are not published anywhere readable.

## 26. Pick whole sections such as Indian Cinema, with their topics folded inside
- Asked: 2026-12-06
- Words: "It will be complex to select sections when we introduce world level sections to play. So we should have global
  level selection like in Films, we can directly select Indian Cinema and it will auto select [the 12 film topics]
  and upon selecting Indian TV/Streaming section it will auto select auto sub category of Indian TV/Streaming like
  [Indian Web Series, Netflix Around the World, Indian TV Shows, Cartoons & Comics] so users can get any questions
  within those sections. While In custom game, user can select Indian Cinema or can custom select only a few of sub
  categories like [7 of the film topics] and nothing else. And those should allow to have questions from any of those
  sub sections within that Indian Cinema category so we can have easy selection of categories instead of diving into
  independent ones. So when we invest more in future for like Hollywood and US TV/Streaming, we can have section
  easily like US Cinema or US TV/Streaming and vice versa. And so does the same for sports and everything which can
  be selected based on category and sub categories can be auto selected."
- Also: "we do not need to display all sections within Films because it will be a long page when we introduce all
  world level categories/sub categories in future, so we can have expandable row section to see upon clicking Film
  button which expands categories below and upon re-clicking the same Films button, it hides everything under it. So
  we can only see primary categories like Films, TV and streaming, Music etc and upon clicking those button, we can
  see sub categories within that."
- Status: built (2026-12-06): nine sections such as Indian Cinema in `data/categories.json`. Custom setup picks whole
  sections or single topics; with 3 or more sections picked, each is one column with questions from all of its picked
  topics. The home page shows one card per group that opens a tree of its sections and topics (feedback #16). India
  Mix plays 5 section columns a round. Group and section icons are placeholders until Jay picks a style (feedback
  #15).

## 27. Far more questions per topic for far fewer tokens
- Asked: 2026-12-06
- Words: "for questions investigation for grow-bank, we spent hours and millions of tokens but end up with 10-40
  questions which is non-sense and unnecessary spending on tokens. We should spend less and find more questions while
  still make sure to verify and check it to confirm details on it. To note, we need more than 50-400 question per
  section of `Bollywood Retro` or `Film Titles in English` or `Emoji Movies` so at the end we can have thousands of
  questions to play from. Because 10 questions each gives very little room to play twice. So improve our question
  finding mechanism. If needed save everything in memory and steps and we can spawn up a new session to start from
  scratch to have fresh start on agents if needed."
- Also (2026-12-06, on models): "For this, we might not need Opus for this game research, I am not sure which model
  would be the best, but see if you can use some other model to perform better at this." Then: "If opus is best for
  such thing, sure we can keep opus". Kept on Opus 5.5, with less effort for the easier stages (see `DECISIONS.md`).
- Also (2026-12-06, on stuck runs): "For agents if you think they are stuck, Check which has been stuck, and try to
  pause/unpause or try to rerun it. Make sure progress done for the running agents so far is not lost."
- Status: in progress: the bulk pipeline is built (`docs/pipeline.md`, "Bulk runs"). The pilot (2026-12-06) added 73
  questions in 5 topics for 2.8M tokens, about 38k each (35k without 203k repeated by a resume), against 1.24M each
  in wave 4; checkers at max effort were 64% of it, and they caught all 32 planted errors. Next: scale, busiest
  topics first.

## 28. Add Gujarati cinema
- Asked: 2026-12-06
- Words: "To note, it has Telugu cinema, tamil, kannada, then why it does not have Gujarati movies upscale which is big
  screen now and getting famous?"
- Status: in progress: the topic is live with 38 verified questions from the two bulk probes and the pilot
  (2026-12-06), and its icon shows dandiya sticks (feedback #15).

## 29. A fun, animated World of Trivia logo
- Asked: 2026-12-06
- Words: "Also, can we have better trivia logo instead of this plain question mark ```<circle class="disc" cx="32"
  cy="32" r="29"></circle>``` for trivia logo? Can we have some fun, live animated kind of better logo for world of
  trivia?"
- Status: built (2026-12-06): a globe whose meridians turn, a question mark that wobbles every few seconds, and a
  spark in orbit; on the home page also an orbit track and two twinkling stars. Colours follow the theme, and it holds
  still when the device asks for reduced motion.

## 30. Pick and shuffle topics per round, with X to remove and + to add
- Asked: 2026-12-06, on custom setup, with screenshots of a round card and the Topics block
- Words: "If I want to have custom selection of Topics, why cannot I select manually? Also, why don't we provide shuffle
  section per round instead of common above as a big block? Can we have shuffle per round + custom selection of topics
  as I want per round so If I want `Indian Cinema, Indian Sport, Indian Culture & Food, Business & Brands` but do not
  want `World Geography` I can click with small X button and add more topics with + button which opens selection to
  choose topics or larger topic selection and their sub categories like you can select `Indian TV & Streaming` or sub
  topics individually like Indian Web Series, Netflix Around the World and Cartoons & Comics only."
- Status: built (2026-12-06), then reshaped by feedback #21 and #22 the same day: each round in custom setup has its
  own 2 to 5 categories (feedback #23). A category is a section with the topics picked inside it and is one column on the board. Each
  chip has an x; "+ Add categories" shows the sections as tiles, and a tile adds its section with all of its topics
  and opens them below it, where a click leaves a topic out or brings it back; clicking a chip's name opens its
  topics. Each round has its own Shuffle, and the shared Topics block is gone.
