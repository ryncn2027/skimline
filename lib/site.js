/*
 * Skimline: what it knows about news sites in general. Shared by the panel and by the
 * script that reads a page, so both agree on what counts as an article.
 */
(function (root) {
  'use strict';

  const clean = s => String(s || '').replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
  const hostOf = u => { try { return new URL(u).hostname.replace(/^(www|edition|amp|m)\./, ''); } catch { return ''; } };

  const NAMES = {
    'wsj.com': 'The Wall Street Journal', 'nytimes.com': 'The New York Times', 'barrons.com': "Barron's", 'marketwatch.com': 'MarketWatch',
    'bloomberg.com': 'Bloomberg', 'reuters.com': 'Reuters', 'ft.com': 'Financial Times', 'cnbc.com': 'CNBC', 'washingtonpost.com': 'The Washington Post',
    'bbc.com': 'BBC News', 'bbc.co.uk': 'BBC News', 'cnn.com': 'CNN', 'apnews.com': 'AP News', 'theguardian.com': 'The Guardian', 'economist.com': 'The Economist',
    'npr.org': 'NPR', 'axios.com': 'Axios', 'politico.com': 'Politico', 'theverge.com': 'The Verge', 'techcrunch.com': 'TechCrunch', 'forbes.com': 'Forbes',
    'businessinsider.com': 'Business Insider', 'finance.yahoo.com': 'Yahoo Finance', 'seekingalpha.com': 'Seeking Alpha', 'tipranks.com': 'TipRanks', 'investing.com': 'Investing.com',
  };
  // A site that is not in the list goes by the name it gives itself, when that looks like a name.
  const siteName = (u, own) => NAMES[hostOf(u)] || (/^[^\s|:/]{2,}(?: [^\s|:/]+){0,4}$/.test(clean(own)) && clean(own).length <= 32 ? clean(own) : hostOf(u));

  // Subscription publishers. Their terms tend to forbid scripts that collect articles (Dow Jones
  // and The New York Times say so outright), and each background read could use up a free article.
  // The page you have open is still skimmed; reading more behind it is off until you turn it on.
  const CAREFUL = ['wsj.com', 'barrons.com', 'marketwatch.com', 'nytimes.com', 'washingtonpost.com', 'bloomberg.com', 'ft.com', 'economist.com', 'reuters.com',
    'businessinsider.com', 'theatlantic.com', 'newyorker.com', 'wired.com', 'latimes.com', 'bostonglobe.com', 'seekingalpha.com', 'telegraph.co.uk', 'thetimes.com', 'tipranks.com'];
  const careful = u => CAREFUL.some(d => hostOf(u) === d || hostOf(u).endsWith('.' + d));

  // ---------------------------------------------------------------- is this address an article?

  const NOT_STORY = /^(about|account|accounts|ads?|advertis\w*|all|apps?|archives?|audio|authors?|bookmarks?|buyside|careers|category|categories|columnists?|comments?|contact|contributors?|corrections|coupons?|crosswords?|customer\w*|events?|experts?|faq|feedback|feeds?|games?|gift\w*|help|horoscopes?|jobs|legal|login|logout|members?|membership|myaccount|newsletters?|people|person|photos?|podcasts?|policies|privacy|profile|profiles|programs|puzzles|register|rss|search|settings|shop|shopping|shows?|signin|signup|site-?map|staff|store|subscri\w*|support|tags?|terms\w*|topics?|trends?|tv|users?|video|videos|watch|weather|wirecutter)$/i;
  const FILE = /\.(?:jpe?g|png|gif|webp|svg|mp[34]|flv|pdf|css|js|xml|ico|zip)$/i;
  const DATE = /\/(?:19|20)\d{2}[/-](?:\d{1,2}|[a-z]{3})(?:[/-]\d{1,2})?(?:\/|-|$)/i;
  const STORY_DIR = /\/(?:articles?|story|stories|blogs?|posts?|p|content|opinions?)\/[^/]{6,}/i;

  function isArticleUrl(u) {
    let url;
    try { url = new URL(u); } catch { return false; }
    if (!/^https?:$/.test(url.protocol) || FILE.test(url.pathname)) return false;
    const parts = url.pathname.split('/').filter(Boolean);
    if (!parts.length || parts.some(p => NOT_STORY.test(p))) return false;
    let slug = parts[parts.length - 1];
    if (/^index\.\w+$/i.test(slug)) slug = parts[parts.length - 2] || '';
    const stem = slug.replace(/\.\w{2,5}$/, '');
    const hyphens = (stem.match(/[-_]/g) || []).length;
    if (DATE.test(url.pathname)) return stem.length >= 6 && !/^\d{1,2}$/.test(stem); // /2026/12/21/ alone is a day's archive
    if (STORY_DIR.test(url.pathname)) return hyphens >= 2 || /\d/.test(stem) || stem.length >= 18;
    if (hyphens >= 3 && stem.length >= 20) return true;
    return /\d{5,}/.test(url.pathname) && parts.length >= 2;       // /news/details/387323
  }

  // ---------------------------------------------------------------- topics

  const SECTIONS = [
    ['Markets', /^(markets?|investing|stocks?|finance|personal-finance|wealth|your-money|money|funds|etfs?|commodities|currencies|bonds|crypto|cryptocurrency|trading|daily)$/],
    ['Business', /^(business|companies|industries|industry|autos?|energy|retail|media|real-?estate|property|economy|economics|deals|dealbook|work|careers-and-leadership|sustainable-business)$/],
    ['Tech', /^(tech|technology|ai|artificial-intelligence|science-technology|gadgets|cybersecurity|personal-tech|startups|apps)$/],
    ['Politics', /^(politics|us-politics|elections?|policy|congress|white-house|government|law|uk-politics)$/],
    ['World', /^(world|international|europe|asia|china|africa|americas|middle-?east|uk|global|india|ukraine|russia|australia)$/],
    ['US', /^(us|us-news|nation|national|u-s|nyregion|local|new-york)$/],
    ['Health', /^(health|well|wellness|healthcare|medicine|pharma)$/],
    ['Science', /^(science|climate|environment|space|energy-environment|weather-climate)$/],
    ['Opinion', /^(opinions?|commentary|commentisfree|editorials?|columns?|ideas|analysis)$/],
    ['Sport', /^(sports?|football|soccer|nba|nfl|mlb|tennis|golf|cricket|athletic|olympics)$/],
    ['Culture', /^(arts?|culture|entertainment|movies|music|books|style|lifestyle|life|food|travel|fashion|theater|television|celebrity|arts-culture|lifeandstyle)$/],
  ];
  const WORDS = [
    ['Markets', /\b(stocks?|shares|dow|nasdaq|s&p|investors?|bonds?|yields?|treasur\w+|wall street|earnings|dividend\w*|bitcoin|crypto\w*|etfs?|hedge funds?|rall(?:y|ies))\b/gi],
    ['Business', /\b(compan(?:y|ies)|ceo|profits?|sales|merger|acqui\w+|layoffs?|inflation|economy|tariffs?|retail\w*|fed|interest rates?|jobs report|bank\w*|housing)\b/gi],
    ['Tech', /\b(ai|artificial intelligence|openai|apple|google|microsoft|meta|chips?|software|app|robots?|startup|cyber\w*|iphone|nvidia)\b/gi],
    ['Politics', /\b(president|senate|congress|house|republicans?|democrats?|election|vote\w*|white house|supreme court|bill|governor|minister|parliament|campaign)\b/gi],
    ['World', /\b(war|ukraine|russia\w*|china|chinese|israel\w*|gaza|iran\w*|europe\w*|nato|u\.n\.|troops|missiles?|refugees?|embassy)\b/gi],
    ['Health', /\b(health|hospital\w*|doctors?|vaccines?|disease|cancer|drug\w*|patients?|fda|virus|medical)\b/gi],
    ['Science', /\b(climate|scientists?|researchers?|nasa|space|planet|species|study|storm\w*|earthquake|wildfires?)\b/gi],
    ['Sport', /\b(game|season|coach|team|league|playoffs?|championship|quarterback|goal|match|cup)\b/gi],
    ['Culture', /\b(film|movie|album|show|actor|actress|singer|book|novel|museum|restaurant|recipe|fashion|celebrit\w+)\b/gi],
  ];
  // The site's own section, when the address names one, is better than guessing from words.
  function topicOf(a) {
    let parts = [];
    try { parts = new URL(a.url).pathname.toLowerCase().split('/').filter(Boolean).slice(0, -1); } catch { /* no address */ }
    if (a.section) parts.push(a.section.toLowerCase().trim().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''));
    for (const p of parts.reverse()) for (const [name, re] of SECTIONS) if (re.test(p)) return name;
    let best = 'Other', top = 0;
    for (const [name, re] of WORDS) {
      const s = 3 * ((a.title || '').match(re) || []).length + ((a.teaser || '').match(re) || []).length + ((a.tldr || '').match(re) || []).length;
      if (s > top) { best = name; top = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- the headline inside a link

  // A link often wraps labels too ("Premium", "Market News"), and their text runs straight into the
  // headline. The address repeats the headline, so the piece of the link that matches it best is it.
  const slugWords = u => { try { return new Set((new URL(u).pathname.split('/').filter(Boolean).pop() || '').toLowerCase().replace(/\.\w{2,5}$/, '').split(/[^a-z0-9]+/).filter(Boolean)); } catch { return new Set(); } };
  function headlineIn(link, url) {
    const slug = slugWords(url);
    if (slug.size < 3) return null;
    let best = null, top = 0.5; // below this the address says too little to decide
    for (const el of [link, ...link.querySelectorAll('*')]) {
      const text = clean(el.textContent);
      if (text.length < 12 || text.length > 300) continue;
      const w = new Set(text.toLowerCase().replace(/['\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean));
      let hit = 0;
      for (const x of w) if (slug.has(x)) hit++;
      const f = 2 * hit / (w.size + slug.size);
      if (f >= top) { top = f; best = el; } // on a tie the inner one, which carries the real font size
    }
    return best;
  }

  const api = { headlineIn, clean, hostOf, siteName, careful, isArticleUrl, topicOf };
  root.SKSite = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
