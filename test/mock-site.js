// A fake www.tipranks.com for end-to-end tests. All content is made-up test data.
// It exercises the three ways an article can be read (JSON-LD, plain <p> tags,
// Next.js __NEXT_DATA__), a listing page that only ships JSON, a 404 and a slow page.

const HOUR = 3600e3;
// "3h ago" -> the exact time an article page would carry
const when = a => { const m = /(\d+)(m|h|d)/.exec(a.ago); return new Date(Date.now() - m[1] * { m: 60e3, h: HOUR, d: 24 * HOUR }[m[2]]).toISOString(); };

const A = [
  { t: 'NVDA', slug: 'nvidia-nasdaqnvda-stock-jumps-after-earnings-beat-and-raised-guidance', kind: 'ld', ago: '1h ago',
    title: 'Nvidia (NASDAQ:NVDA) Stock Jumps 4.8% After Earnings Beat and Raised Guidance',
    teaser: 'Data-center revenue topped estimates again and management lifted its outlook for next quarter.',
    body: ['Nvidia reported quarterly revenue well ahead of Wall Street expectations, driven by record data-center sales.', 'The company raised guidance for the next quarter, citing strong demand for its newest accelerators.', 'Shares jumped 4.8% in early trading as several analysts lifted their price targets.', 'Management said supply constraints are easing and margins should stay robust.'] },
  { t: 'NVDA', slug: 'analyst-raises-price-target-on-nvidia-nasdaqnvda-sees-upside', kind: 'dom', ago: '6h ago',
    title: 'Analyst Raises Price Target on Nvidia (NASDAQ:NVDA), Sees 28% Upside',
    teaser: '',
    body: ['A top-rated analyst raised the price target on Nvidia and reiterated a Buy rating.', 'The new target implies 28% upside from current levels.', 'The analyst pointed to accelerating growth in networking and software as underappreciated catalysts.'] },
  { t: 'NVDA', slug: 'nvidia-nasdaqnvda-stock-climbs-after-earnings-beat-raised-guidance-again', kind: 'ld', ago: '2h ago',
    title: 'Nvidia (NVDA) Stock Climbs 4.8% After Earnings Beat, Raised Guidance',
    teaser: 'A second write-up of the same results.',
    body: ['Nvidia beat estimates and raised guidance, sending the stock up 4.8%.'] },
  { t: 'NVDA', slug: 'nvidia-nasdaqnvda-faces-fresh-export-curb-concerns-in-china', kind: 'next', ago: '1d ago',
    title: 'Nvidia (NASDAQ:NVDA) Faces Fresh Export Curb Concerns in China',
    teaser: 'New rules could weigh on sales in a key region.',
    body: ['Reports of tighter export rules raised concerns about Nvidia sales in China.', 'Analysts warned the curbs could create a revenue shortfall in the region, although demand elsewhere remains strong.', 'The uncertainty may pressure the stock in the near term.'] },
  { t: 'AAPL', slug: 'apple-nasdaqaapl-announces-date-for-fiscal-q1-earnings-call', kind: 'ld', ago: '2d ago',
    title: 'Apple (NASDAQ:AAPL) Announces Date for Fiscal Q1 Earnings Call',
    teaser: 'The company will publish results after the market close on the scheduled date.',
    body: ['Apple said it will report fiscal first-quarter results after the market close.', 'A conference call with management will follow the release.'] },
  { t: 'AAPL', slug: 'apple-nasdaqaapl-raises-dividend-and-expands-share-buyback-program', kind: 'dom', ago: '3d ago',
    title: 'Apple (NASDAQ:AAPL) Raises Dividend and Expands Share Buyback Program',
    teaser: 'The board approved a dividend increase and a larger repurchase authorization.',
    body: ['Apple raised its quarterly dividend and expanded its share buyback program.', 'The move signals confidence in cash flow, which remains impressive.', 'Investors welcomed the capital return news.'] },
  { t: 'TSLA', slug: 'tesla-nasdaqtsla-slides-as-deliveries-miss-estimates', kind: 'ld', ago: '2h ago',
    title: 'Tesla (NASDAQ:TSLA) Slides 6% as Deliveries Miss Estimates',
    teaser: 'Quarterly deliveries came in below consensus as demand softened in key markets.',
    body: ['Tesla shares fell 6% after quarterly deliveries missed estimates.', 'The company cited weak demand in Europe and price pressure in China.', 'Some analysts warned that margins could face further pressure next year.'] },
  { t: 'TSLA', slug: 'tesla-nasdaqtsla-hit-with-class-action-lawsuit-over-autopilot-claims', kind: 'dom', ago: '1d ago',
    title: 'Tesla (NASDAQ:TSLA) Hit with Class Action Lawsuit over Autopilot Claims',
    teaser: '',
    body: ['Investors filed a class action lawsuit alleging Tesla overstated the capabilities of its driver-assistance software.', 'The company has not commented on the lawsuit.'] },
  { t: 'TSLA', slug: 'tesla-nasdaqtsla-downgraded-to-hold-at-major-bank-price-target-cut', kind: 'missing', ago: '4d ago',
    title: 'Tesla (NASDAQ:TSLA) Downgraded to Hold at Major Bank; Price Target Cut',
    teaser: 'The bank cited slowing growth and valuation concerns.', body: [] },
  { t: 'MSFT', slug: 'microsoft-nasdaqmsft-wins-major-cloud-contract-with-defense-department', kind: 'ld', ago: '2d ago',
    title: 'Microsoft (NASDAQ:MSFT) Wins Major Cloud Contract with Defense Department',
    teaser: 'The multi-year award expands Azure\u2019s government business.',
    body: ['Microsoft was awarded a multi-year cloud contract by the Defense Department.', 'Analysts called the win a meaningful catalyst for Azure growth.'] },
  { t: 'MSFT', slug: 'microsoft-nasdaqmsft-stock-is-azure-growth-slowing-down-now', kind: 'slow', ago: '5d ago',
    title: 'Microsoft (NASDAQ:MSFT) Stock: Is Azure Growth Slowing Down Now?',
    teaser: '',
    body: ['Azure growth decelerated slightly last quarter, raising questions about competition.', 'Still, management remains confident about AI-driven demand and the long-term opportunity.'] },
  { t: 'KO', slug: 'coca-cola-nyseko-reiterated-buy-rating-as-volumes-stay-resilient', kind: 'ld', ago: '1d ago',
    title: 'Coca-Cola (NYSE:KO) Reiterated Buy Rating as Volumes Stay Resilient',
    teaser: 'An analyst reiterated a Buy rating, pointing to resilient volumes and pricing power.',
    body: ['An analyst reiterated a Buy rating on Coca-Cola.', 'Volumes have been resilient despite price increases, and the dividend remains attractive.'] },

  // Market-only stories
  { t: 'PLTR', slug: 'palantir-nasdaqpltr-soars-to-all-time-high-on-ai-demand', kind: 'ld', ago: '30m ago', market: true,
    title: 'Palantir (NASDAQ:PLTR) Soars 9% to All-Time High on AI Demand',
    teaser: 'Commercial customer growth accelerated sharply.',
    body: ['Palantir shares soared 9% to an all-time high.', 'Commercial revenue growth accelerated as customers expanded AI deployments.'] },
  { t: 'INTC', slug: 'intel-nasdaqintc-plunges-after-weak-guidance-disappoints-investors', kind: 'dom', ago: '1h ago', market: true,
    title: 'Intel (NASDAQ:INTC) Plunges 11% After Weak Guidance',
    teaser: 'The chipmaker\u2019s outlook fell short of expectations.',
    body: ['Intel shares plunged 11% after the company issued weak guidance.', 'Management cited soft demand in PCs and ongoing margin pressure.'] },
  { t: 'AMD', slug: 'amd-nasdaqamd-upgraded-to-buy-analyst-sees-upside', kind: 'ld', ago: '2h ago', market: true,
    title: 'AMD (NASDAQ:AMD) Upgraded to Buy; Analyst Sees 35% Upside',
    teaser: 'The analyst expects market share gains in data-center CPUs and GPUs.',
    body: ['AMD was upgraded to Buy with a price target implying 35% upside.', 'The analyst expects market share gains to continue next year.'] },
  { t: 'BA', slug: 'boeing-nyseba-halts-deliveries-after-safety-recall-issue', kind: 'dom', ago: '3h ago', market: true,
    title: 'Boeing (NYSE:BA) Halts Deliveries After Safety Recall',
    teaser: 'Regulators are reviewing the issue.',
    body: ['Boeing halted deliveries of some jets after a safety recall.', 'The delay could weigh on cash flow this quarter.'] },
  { t: '', slug: 'fed-holds-rates-steady-as-markets-await-inflation-data', kind: 'ld', ago: '4h ago', market: true,
    title: 'Fed Holds Rates Steady as Markets Await Inflation Data',
    teaser: 'Policymakers left the benchmark rate unchanged.',
    body: ['The Federal Reserve left interest rates unchanged at its meeting.', 'Officials said they will watch incoming data closely.'] },
  { t: 'SMCI', slug: 'super-micro-nasdaqsmci-tumbles-on-delayed-annual-filing', kind: 'ld', ago: '5h ago', market: true,
    title: 'Super Micro (NASDAQ:SMCI) Tumbles on Delayed Annual Filing',
    teaser: 'The company delayed its annual report.',
    body: ['Super Micro shares tumbled after the company delayed its annual filing.', 'The delay renewed concerns about internal controls.'] },
];

const HOLDINGS = ['NVDA', 'AAPL', 'TSLA', 'MSFT', 'KO', 'JNJ'];
const ORIGIN = 'https://www.tipranks.com';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(title, inner, head = '') {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>${head}
  <script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>
  <style>body{font:14px sans-serif;margin:0;background:#fff}nav{padding:10px;background:#123;color:#fff}nav a{color:#fff;margin-right:12px}
  .wrap{display:flex;gap:20px;padding:16px}.list{flex:1}.card{border:1px solid #ddd;padding:10px;margin-bottom:10px}aside{width:220px}</style></head>
  <body><header><nav><a href="/">TipRanks</a><a href="/news/stock-analysis">Analysis</a><a href="/news/market-news">Market News</a><a href="/stocks/spy/forecast">SPY</a></nav></header>${inner}</body></html>`;
}

function card(a, i) {
  if (i % 2) { // no heading, labels run straight into the headline, as seen on the live site
    const cut = a.body[0] && a.teaser ? a.body.join(' ').slice(0, 90) + '...' : a.teaser;
    return `<div class="card"><a href="/news/${a.slug}"><div class="titleWrap"><div><span>Premium</span><span>Stock Analysis &amp; Ideas</span></div><div><span>${esc(a.title)}</span></div></div></a>
      ${cut ? `<p>${esc(cut)}</p>` : ''}<span class="meta">${esc(a.ago)}</span><a href="/stocks/${a.t.toLowerCase()}/forecast">${a.t}</a></div>`;
  }
  return `<div class="card"><a href="/news/${a.slug}"><h3 class="title">${esc(a.title)}</h3></a>
    ${a.teaser ? `<p class="desc">${esc(a.teaser)}</p>` : ''}<span class="meta">${esc(a.ago)}</span>
    ${a.t ? `<a href="/stocks/${a.t.toLowerCase()}/forecast">${a.t}</a>` : ''}</div>`;
}

function articlePage(a) {
  const bodyHtml = a.body.map(p => `<p>${esc(p)}</p>`).join('');
  const related = `<aside><h4>Related</h4><p>Not investment advice. Lorem ipsum disclaimer text that should not be chosen as the article body.</p></aside>`;
  if (a.kind === 'ld' || a.kind === 'slow') {
    const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: a.title, description: a.teaser, datePublished: when(a), articleBody: bodyHtml };
    return page(a.title + ' - TipRanks.com', `<div class="wrap"><main><h1>${esc(a.title)}</h1><div id="app">Loading\u2026</div></main>${related}</div>`,
      `<meta property="og:title" content="${esc(a.title)}"><script type="application/ld+json">${JSON.stringify(ld)}</script>`);
  }
  if (a.kind === 'dom') {
    return page(a.title + ' - TipRanks.com', `<div class="wrap"><main><article><h1>${esc(a.title)}</h1><div class="article-body">${bodyHtml}
      <p>Disclosure: this is test content written to check that the article body is found and the tightest container is chosen.</p></div></article>
      <div class="related-articles"><div class="card"><a href="/news/some-other-unrelated-article-about-markets-today"><h3>Unrelated</h3></a></div></div></main>${related}</div>`);
  }
  if (a.kind === 'next') {
    const data = { props: { pageProps: { article: { title: a.title, content: bodyHtml } } } };
    return page(a.title + ' - TipRanks.com', `<div id="__next"><h1>${esc(a.title)}</h1></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`);
  }
  return null;
}

function handle(urlStr) {
  const u = new URL(urlStr);
  const p = u.pathname.replace(/\/$/, '') || '/';
  if (p === '/' ) return { body: page('TipRanks (mock)', '<div class="wrap"><main><h1>Home</h1></main></div>') };
  if (p === '/smart-portfolio/holdings') {
    const rows = HOLDINGS.map(t => `<tr><td><a href="/stocks/${t.toLowerCase()}/forecast">${t}</a></td><td>10</td><td>$100</td></tr>`).join('');
    return { body: page('Mock portfolio (test data) - TipRanks', `<div class="wrap"><main><h1>My Portfolio</h1><table><tbody>${rows}</tbody></table></main>
      <aside><h4>Trending</h4><a href="/stocks/gme/forecast">GME</a></aside></div>`) };
  }
  if (p === '/news') {
    const list = A.filter(a => a.market || ['NVDA', 'TSLA'].includes(a.t)).slice(0, 14).map(card).join('');
    return { body: page('Mock market news (test data) - TipRanks', `<div class="wrap"><main><div class="list">${list}</div></main>
      <aside><h4>Trending</h4>${card(A[4])}</aside></div>`) };
  }
  let m = /^\/stocks\/([a-z.]+)\/stock-news$/.exec(p);
  if (m) {
    const t = m[1].toUpperCase();
    const own = A.filter(a => a.t === t && !a.market);
    const side = `<aside><h4>Popular</h4>${card(A.find(a => a.t === 'PLTR'))}</aside>`;
    if (t === 'KO') { // listing that only ships JSON, like a client-rendered Next.js page
      const data = { props: { pageProps: { news: own.map(a => ({ title: a.title, link: `/news/${a.slug}`, description: a.teaser, date: when(a), tickers: [t] })) } } };
      return { body: page(`${t} news`, `<div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`) };
    }
    if (t === 'JNJ') return { status: 404, body: page('Not found', '<h1>404</h1>') };
    if (t === 'CFX') return { status: 403, body: '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/x.js"></script></body></html>' };
    return { body: page(`${t} news`, `<div class="wrap"><main><div class="list">${own.map(card).join('')}</div></main>${side}</div>`) };
  }
  m = /^\/news\/([a-z0-9-]+)$/.exec(p);
  if (m) {
    const a = A.find(x => x.slug === m[1]);
    if (!a || a.kind === 'missing') return { status: 404, body: page('Not found', '<h1>404</h1>') };
    return { body: articlePage(a), delay: a.kind === 'slow' ? 1500 : 60 + Math.floor(Math.random() * 120) };
  }
  return { status: 404, body: page('Not found', '<h1>404</h1>') };
}

module.exports = { handle, ARTICLES: A, HOLDINGS, ORIGIN };
