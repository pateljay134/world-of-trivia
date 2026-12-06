// Fresh material for question runs, so every run has new things to ask about: the films listed on Wikipedia's
// "List of <language> films of <year>" pages and the month's most-read English Wikipedia articles. Writers still
// check every fact; these are only pointers.

const UA = 'WorldOfTriviaBot/1.0 (+https://github.com/pateljay134/world-of-trivia)';
const LANGUAGES = { hi: 'Hindi', te: 'Telugu', ta: 'Tamil', ml: 'Malayalam', kn: 'Kannada', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati' };
const SKIP = /^(\.|Main_Page|Special:|Wikipedia:|File:|Portal:|Help:|Category:|Template:|Talk:|User:|Deaths_in|List_of|XXX|Pornhub|xHamster|XNXX|XVideos)|election|politic|party_\(|_party$/i;

async function getJSON(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

// Film titles linked in italics in the year's list page, in page order.
export async function filmListTitles(industry, year) {
  const language = LANGUAGES[industry];
  if (!language) return [];
  const page = `List_of_${language}_films_of_${year}`;
  const data = await getJSON(`https://en.wikipedia.org/w/api.php?action=parse&page=${page}&prop=text&format=json&formatversion=2&redirects=1`);
  const html = (data.parse && data.parse.text) || '';
  const titles = [];
  const re = /<i><a href="\/wiki\/[^"]+" title="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    const title = m[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
    if (!titles.includes(title)) titles.push(title);
  }
  return titles;
}

// The month's most-read English Wikipedia articles, minus navigation and adult pages.
export async function topArticles(year, month, limit = 150) {
  const mm = String(month).padStart(2, '0');
  const data = await getJSON(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${year}/${mm}/all-days`);
  const articles = (data.items && data.items[0] && data.items[0].articles) || [];
  return articles.map((a) => a.article).filter((a) => !SKIP.test(a)).slice(0, limit).map((a) => a.replace(/_/g, ' '));
}

// Pointers for one topic. today is YYYY-MM-DD.
export async function freshFor(cat, today) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const out = [];
  if (cat.domain === 'film' && cat.industry && (!cat.era || cat.era.to === null || cat.era.to >= year - 1)) {
    for (const y of [year, year - 1]) {
      try {
        const titles = await filmListTitles(cat.industry, y);
        if (titles.length) out.push(`Films from Wikipedia's "List of ${LANGUAGES[cat.industry]} films of ${y}" (check each release date is at least 14 days ago): ${titles.slice(0, 40).join('; ')}`);
      } catch (err) {
        // A missing list page just means no pointers for that year.
      }
    }
  }
  if (['tv', 'sport', 'people', 'culture', 'film', 'music'].includes(cat.domain)) {
    try {
      const prev = month === 1 ? [year - 1, 12] : [year, month - 1];
      const top = await topArticles(prev[0], prev[1]);
      out.push(`Most-read English Wikipedia articles last month (use only the ones that fit this topic's rules): ${top.slice(0, 80).join('; ')}`);
    } catch (err) {
      // No trending list this time.
    }
  }
  return out;
}
