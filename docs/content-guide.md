# Content guide

The rules every World of Trivia question follows. The question-writing and checking agents get this file word for
word, so it is the single source of truth. Each topic's own inclusion rules are in `data/categories.json`.

## Audience

A mixed room: families and friends, ages 12 to 70, mostly Indian or of Indian origin for the India edition, with
different levels of fandom. Questions are read aloud by a host, so they must make sense heard once.

## A good question

- One clear question with exactly one correct answer. If two answers are both right, list both in `alt` or rewrite the
  question until only one is.
- Short: the question is 25 words or fewer (plot riddles 60 or fewer); the answer is a name, title, place, number or
  short phrase.
- Read aloud it is unambiguous. Name the year or language whenever a remake or another film shares the title (*Drishyam*
  is a 2013 Malayalam film and a 2015 Hindi film).
- No trick wording, no negatives ("Which of these is NOT..."), no "Which of the following" without options.
- Answers use the Wikipedia article title for films, people and places (*777 Charlie*, not "Charlie 777"); common
  spellings and short forms go in `alt`.

## Difficulty tiers

Judged against the audience above.

| Tier | Points | Who knows it | Typical content |
|---|---|---|---|
| 1 | 100 | about 80% of the room | the headline fact about the most famous things |
| 2 | 200 | about 60% | a famous thing, a less central fact |
| 3 | 300 | 35 to 50%, regular fans | specific facts and favourites |
| 4 | 400 | 15 to 30%, big fans | supporting details, older or smaller titles; the hint makes it gettable |
| 5 | 500 | 5 to 15% | deep but fair; never budgets, runtimes, exact box office or obscure crew |

## Hints

A hint is a fact and is checked like the answer. It must:
- be true and sourced;
- narrow the field towards the answer;
- not contain the answer, any distinctive word of it, or an obvious give-away (initials, rhymes);
- not repeat information the question already gives ("Not a spinner" when the question says "fast bowler");
- never lean on a stereotype about a region, religion, caste, gender or body.

## Notes

The note is shown with the answer: one or two short sentences of context, such as the year, the star or a fun fact.
Every fact in it is sourced.

## Sources

- Every factual statement in the question, answer, hint and note cites its source with a verbatim quote of 200
  characters or fewer that supports it. Wikipedia quotes record the revision id they were copied from.
- Questions come from two kinds of run, and the rule for numbers, dates and awards depends on which:
  - Research runs, where agents fetch pages: numbers, dates (including film years), records, firsts, superlatives,
    "only" or "never" claims, and awards need two independent sources, at least one outside Wikipedia and Wikidata.
  - Bulk runs, where agents get packs of Wikipedia sentences and Wikidata claims and cite only those: a year or a date
    counts as checked twice when a cited Wikipedia sentence gives it and it equals the question's main subject's own
    Wikidata date (release, birth, founding or event; never an award's date); an award, medal or win counts when a
    cited sentence names it and Wikidata lists it (award received, winner or victory). Code compares them and drops
    the question on any mismatch. Bulk runs leave out every other number (decades and ordinals too), and records,
    firsts, superlatives, "only" and "never" claims.
- Good second sources: The Hindu, The Indian Express, Hindustan Times, The Times of India, Filmfare,
  Bollywood Hungama, Box Office India and Sacnilk (rankings only), oscars.org, icc-cricket.com, bcci.tv, Olympedia,
  worldathletics.org, UNESCO World Heritage Centre, Incredible India, ISRO, NASA, nobelprize.org, company history
  pages, Netflix Tudum, the official Geographical Indications registry.
- Never cited: IMDb, ESPNcricinfo, Cricbuzz, Howstat, olympics.com, Britannica (they refuse automated fetches, so the
  quote cannot be re-checked), fan wikis, social media, listicles, recipe blogs for origin claims, AI-written pages.
- Wikidata confirms a structured fact (a date, an award, a director, the cast, the original language and the like)
  only when it agrees with Wikipedia. It has known errors (it dates *777 Charlie* 2021-01-01; the film released in
  2022).

## Film rules

- A film's industry is its original language: Hindi films are Bollywood; Telugu, Tamil, Malayalam, Kannada, Bengali,
  Marathi and Gujarati films belong to their own topics. Hindi remakes count as Bollywood; Hindi-dubbed releases of
  other-language films never do. A film shot in several languages at the same time counts for each language it was
  shot in.
- A film's year appears only when Wikipedia's year and the first theatrical release year in India agree. If they differ
  (a festival premiere one year, the cinema release the next), leave the year out.
- Streaming shows name the platform where they first premiered, and any later move (*Little Things* started on Dice
  Media's YouTube channel in 2016; Netflix took it over from season 2 in 2018).
- No exact box-office figures. Rankings only when two box-office sources agree.
- No song lyrics beyond a song's title. Film dialogue lines may be quoted when they are 20 words or fewer.

## People

- Birthplace, home city and team are different facts. Shami grew up in Amroha, Uttar Pradesh, and plays domestic
  cricket for Bengal; "a fast bowler from Bengal" is misleading. Saina Nehwal was born in Hisar, Haryana.
- No questions about private individuals, health, relationships, deaths used as clues, or legal cases.

## Facts that change

Words such as still, current, currently, latest, now, record, highest, lowest, most, first, only, ever, so far, to date,
youngest, oldest and reigning need one of:
- a year in the same sentence ("In 2014, Rohit Sharma scored 264 in an ODI against Sri Lanka."), or
- `time.asOf` (the month the fact was checked) and `time.recheckBy` (6 months ahead for running records, 12 months for
  other facts that can change).

"First" facts about the past are stable ("the first Indian woman to win an Olympic medal" stays true). Nothing about
events or releases under 14 days old.

## Off limits

Party politics and politicians, elections, caste, communal conflict, disputed borders and territories, terrorism,
tragedies as entertainment, sexual content, gore, gambling, alcohol as the point of a question, and anything that
mocks a group of people. Religion and mythology are described respectfully, never ranked or judged; mythology names its
text or version ("In Valmiki's Ramayana ...") and never claims the events happened.

## Formats

- `qa`: a question and a short answer.
- `plot`: the story of a film or series retold without its title, character names or stars (60 words or fewer); the
  answer is the title.
- `quote`: a famous line of film dialogue (20 words or fewer, romanized Hindi with its English meaning); the answer is
  the film.
- `emoji`: three to six emoji (Unicode 13.0 or older) for a film's title or story; the note explains each emoji.
- `translate`: a Hindi film title translated word for word into English; every word's meaning sourced; the answer is
  the original title.

## Reworking older questions

Questions taken from an earlier quiz are seeds, not copies: rewrite the wording, re-source every fact, fix wrong hints
and dates, and move each to the right topic. A rewritten question must not reuse the original's wording (film dialogue
quotes excepted). Drop any seed that cannot meet this guide.
