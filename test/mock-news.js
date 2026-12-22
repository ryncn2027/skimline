// Made-up news sites for the tests. The Daily Ledger is an ordinary site, "wsj.com" stands
// in for a subscription site (invented text, nothing from the real one), and Grumpy News refuses.
// Market Post and Street Wire carry invented company news; My Broker has a table of holdings.
const P = (...x) => x;
const LEDGER = [
  { s: 'business', slug: 'riverton-ferry-operator-to-cut-fares-after-record-summer', h: 'Riverton ferry operator to cut fares after record summer', d: 'Harbor Lines will lower most tickets by 12 percent from March, its first cut in nine years.',
    t: P('RIVERTON (Ledger) - Harbor Lines, the company that runs the Riverton ferries, said on Monday it would cut most fares by 12 percent from March 1 after carrying a record 4.2 million passengers this summer.',
      'The cut is the first in nine years. A single crossing will cost $3.50, down from $4, while monthly passes fall to $96.',
      '"We had the best summer in our history and we want people to keep coming back," said Dana Whitlock, the chief executive.',
      'Revenue rose 18 percent to $61 million in the six months to September, helped by two new routes to the airport. Fuel costs fell 7 percent over the same period.',
      'However, the drivers\' union warned that the company had promised to spend the money on crews first. It said 40 positions remain unfilled and that members will vote on a strike in January.',
      'Sign up for our newsletter to get the best of the Ledger every morning.',
      'City officials welcomed the cut. The transport department expects it to take about 3,000 cars a day off the old bridge, which is closed to trucks because of cracks found in April.',
      'Harbor Lines plans to order five electric boats next year at a cost of $85 million, with the first due to enter service by 2028.') },
  { s: 'politics', slug: 'council-approves-housing-plan-after-late-night-vote', h: 'Council approves housing plan after late-night vote', d: 'The 8-5 vote clears the way for 2,400 homes on the old rail yard.',
    t: P('The city council approved a plan for 2,400 homes on the old rail yard early on Tuesday, ending a two-year fight over the site.', 'Members voted 8-5 after nine hours of debate. A third of the homes must rent for less than $1,100 a month under the deal.', 'Mayor Ines Okafor called it the largest housing project the city has backed since 1974.', 'Opponents said the plan would overload two schools, and they expect to challenge it in court.', 'Building will start next autumn if the state approves the clean-up of the soil, which is expected to cost $30 million.') },
  { s: 'technology', slug: 'chipmaker-solara-shares-jump-as-ai-orders-double', h: 'Chipmaker Solara jumps as AI orders double', d: '', sec: 'Markets',
    t: P('Shares of chipmaker Solara jumped 14 percent on Monday after the company said orders for its artificial intelligence chips had doubled in three months.', 'Quarterly revenue climbed to $2.8 billion, beating the $2.5 billion analysts had forecast, and Solara raised its outlook for the year.', 'The company said it will open a second plant in Ohio next year and hire 900 workers.', 'Rival Corvane fell 3 percent as investors worried it was losing customers.', 'Solara\'s finance chief said supply would stay tight until the new plant opens.') },
  { s: 'science', slug: 'storm-season-ends-as-quietest-in-two-decades', h: 'Storm season ends as quietest in two decades', d: 'Cooler water kept the number of named storms to six.', t: P('The storm season ended on Sunday with six named storms, the fewest in 20 years, the weather service said.', 'Cooler water in the eastern ocean starved storms of energy, researchers said. Only one reached land.', 'Forecasters warned that the pattern will not last and expect a busier season next year.', 'Damage came to $210 million, compared with $19 billion a year earlier.') },
  { s: 'health', slug: 'clinic-waiting-times-fall-after-evening-openings', h: 'Clinic waiting times fall after evening openings', d: 'Average waits dropped from 19 days to 11.', t: P('Average waits for a clinic visit fell from 19 days to 11 after the health service opened 30 clinics in the evening.', 'The trial cost $6 million and ran for eight months across four districts.', 'Doctors said the change helped people who cannot take time off work.', 'The health department will decide in February whether to extend it to the whole region.') },
  { s: 'business', slug: 'investigation-how-the-bridge-contract-was-won', h: 'Investigation: how the bridge contract was won', d: 'Emails show the winning bidder saw a rival\'s price.', paid: true,
    t: P('Emails seen by the Ledger show that the company that won the $140 million bridge contract saw a rival\'s price two days before bids closed.', 'The council says it is looking into the claim.', 'SECRET-PAID-TEXT the messages name three officials who were copied in on the exchange between the two companies.', 'SECRET-PAID-TEXT one of the officials left the council in June and now works for the winning bidder, records show.') },
  { s: 'world', slug: 'island-nations-sign-fishing-pact-after-four-years', h: 'Island nations sign fishing pact after four years', d: 'Eleven countries agree to cut tuna catches by a fifth.', missing: true, t: [] },
  { s: 'sport', slug: 'rovers-reach-cup-final-after-extra-time-winner', h: 'Rovers reach cup final after extra-time winner', d: 'A goal in the 117th minute settled it.', t: P('Rovers reached the cup final with a 2-1 win over City after a goal in the 117th minute.', 'Substitute Leo Marsh scored with a header from a corner to send 31,000 home fans wild.', 'City had led through an early penalty but lost their captain to injury before half-time.', 'The final will be played on May 17 at the national stadium.') },
];
const HOUR = 3600e3;
const when = a => new Date(Date.now() - (a.ago || 30) * HOUR);
const dayOf = a => when(a).toISOString().slice(0, 10).replace(/-/g, '/');
const page = (title, head, body, extra) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}<style>body{font:16px Georgia;margin:20px;max-width:900px}h2{font-size:30px}h3{font-size:19px}.gone{display:none}</style></head><body><nav><a href="/politics">Politics</a> <a href="/business">Business</a> <a href="/2026/12/21/business/this-link-sits-in-the-menu-only">Menu link that is not a story</a></nav>${body}<footer><a href="/about/our-history-and-our-people-today">About our history and people</a></footer>${extra || ''}</body></html>`;
const urlOf = a => (a.at = a.at || `/${dayOf(a)}/${a.s}/${a.slug}`);

function article(a, site, list) {
  const ld = { '@type': 'NewsArticle', headline: a.h, datePublished: when(a).toISOString(), isAccessibleForFree: !a.paid, ...(a.paid ? { hasPart: [{ '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paid' }] } : {}) };
  const head = `<meta property="og:type" content="article"><meta property="og:site_name" content="${site}"><meta property="og:title" content="${a.h} - ${site}"><meta name="description" content="${a.d}">${a.sec ? `<meta property="article:section" content="${a.sec}">` : ''}<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  // paid text is in the page but hidden, as on real sites that only cover it up
  const body = a.t.map((p, i) => `<p${a.paid && i > 1 ? ` class="paid${a.shown ? '' : ' gone'}"` : ''}>${p}</p>`).join('');
  return page(`${a.h} - ${site}`, head, `<main><article><h1>${a.h}</h1><p class="by">By Sam Porter</p>${body}</article><aside><h4>Most read</h4>${(list || LEDGER).slice(1, 3).map(x => `<a href="${urlOf(x)}">${x.h}</a>`).join('')}</aside></main>`);
}

function front(list, site) {
  const card = (a, i) => `<div class="card"><a href="${urlOf(a)}?ref=home"><img alt=""></a><h${i ? 3 : 2}><a href="${urlOf(a)}?ref=home">${a.h}</a></h${i ? 3 : 2}>${a.d ? `<p>${a.d}</p>` : ''}<a href="${urlOf(a)}#comments">12</a></div>`;
  return page(site, `<meta property="og:type" content="website"><meta property="og:site_name" content="${site}">`, `<main>${list.map(card).join('')}
    <div class="card"><h3><a href="/video/2026/12/21/watch-the-ferry-launch-from-above">Watch the ferry launch from above today</a></h3></div>
    <div class="card"><h3><a href="https://ads.example/2026/12/21/one-weird-trick-for-your-savings-account">One weird trick for your savings account</a></h3></div>
    <div class="card"><h3><a href="/subscribe/holiday-offer-for-new-readers-today">Holiday offer for new readers today only</a></h3></div></main>`);
}

const PAY = LEDGER.slice(0, 5).map(a => ({ ...a }));
PAY[1] = { ...LEDGER[5], h: 'Inside the race to win the bridge contract', slug: 'inside-the-race-to-win-the-bridge-contract-1a2b3c4d' };
PAY[2] = { ...PAY[1], h: 'Subscriber story that is open on screen', slug: 'subscriber-story-that-is-open-on-screen-9f8e7d6c', shown: true, t: PAY[1].t.map(x => x.replace('SECRET-PAID-TEXT the', 'The').replace('SECRET-PAID-TEXT one', 'One')) };

// Escaped the way a real page would be, so the reader sees these as ordinary characters.
const X = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BAD = '<img src=x onerror="window.__pwned=1"> "onmouseover="window.__pwned=1" ![p](https://collector.test/p.png) `$= app.vault` <% tp.system.exec() %>';
const EVIL = [1, 2].map(i => ({ s: 'markets', slug: `bank-shares-fall-after-report-number-${i}-)![p](https:collector.test`, h: X(`Bank shares fall after report number ${i} ${BAD}`), d: X(`Shares fell 9 percent on the news today ${BAD}`), sec: X(BAD),
  t: P(X(`Shares of the bank fell 9 percent on Monday after report number ${i} was published ${BAD}.`), X(`The bank said it lost $${i}20 million in the quarter and will cut 900 jobs ${BAD}.`), X(`Regulators said they plan to open a review next month ${BAD}.`), X('<script>window.__pwned=1</script> was found in the text of the report, officials said on Monday.')) }));

// ---------------------------------------------------------------- company news

const TAIL = 'More details are expected later this week, and people who follow the company closely said they would read the full documents before drawing any conclusions about the months ahead.';
const story = (s, ago, h, d, t, more) => ({ s, ago, h, d, t: t.length ? [...t, TAIL] : t, slug: h.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), ...more });
// Prints names, as most newspapers do.
const POST = [
  story('markets', 1, 'Nvidia Stock Jumps 4.8% After Earnings Beat and Raised Guidance', 'Data-center revenue topped estimates again and management lifted its outlook for next quarter.',
    P('Nvidia reported quarterly revenue well ahead of Wall Street expectations, driven by record data-center sales.', 'The company raised guidance for the next quarter, citing strong demand for its newest accelerators.', 'Shares jumped 4.8% in early trading as several analysts lifted their price targets.', 'Management said supply constraints are easing and margins should stay robust through the first half of next year.')),
  story('politics', 3, 'Senate Passes Budget After Weekend of Late-Night Talks', 'The vote ends a standoff that had closed museums and parks.',
    P('The Senate passed a budget early on Monday after a weekend of talks that ran past midnight.', 'The vote was 61 to 38 and ends a standoff that had closed museums and parks for nine days.', 'Leaders of both parties said they would return to the harder questions in the spring session.')),
  story('business', 2, 'Tesla Slides 6% as Deliveries Miss Estimates', 'Quarterly deliveries came in below consensus as demand softened in key markets.',
    P('Tesla shares fell 6% after quarterly deliveries missed estimates.', 'The company cited weak demand in Europe and price pressure in China.', 'Some analysts warned that margins could face further pressure next year.', 'Tesla said it still expects to start building its cheaper model in the second half of next year.')),
  story('business', 72, 'Apple Raises Dividend and Expands Share Buyback Program', 'The board approved a dividend increase and a larger repurchase authorization.',
    P('Apple raised its quarterly dividend by 4% and expanded its share buyback program by $90 billion.', 'The move signals confidence in cash flow, which remains impressive, the finance chief said.', 'Investors welcomed the capital return news and the stock edged higher in late trading.')),
  story('business', 48, 'Microsoft Wins Major Cloud Contract with Defense Department', 'The multi-year award expands its government business.',
    P('Microsoft was awarded a multi-year cloud contract by the Defense Department.', 'Analysts called the win a meaningful catalyst for growth in the cloud unit.', 'The contract is worth up to $4 billion and runs for seven years, officials said.')),
  story('markets', 4, 'Fed Holds Rates Steady as Markets Await Inflation Data', 'Policymakers left the benchmark rate unchanged.',
    P('The Federal Reserve left interest rates unchanged at its meeting on Tuesday.', 'Officials said they will watch incoming data closely before they decide on the next step.', 'Traders expect the next change in the spring, according to futures prices.')),
  story('markets', 1, 'Intel Plunges 11% After Weak Guidance', 'The chipmaker\u2019s outlook fell short of expectations.',
    P('Intel shares plunged 11% after the company issued weak guidance.', 'Management cited soft demand in PCs and ongoing margin pressure at its factories.', 'The company will cut spending by $2 billion next year, the finance chief said.')),
  story('markets', 0.5, 'Palantir Soars 9% to All-Time High on AI Demand', 'Commercial customer growth accelerated sharply.',
    P('Palantir shares soared 9% to an all-time high.', 'Commercial revenue growth accelerated as customers expanded their AI deployments.', 'The company now has 640 commercial customers, up from 430 a year ago.')),
  story('business', 26, 'Zebulon Mining Strikes Gold at Its Northern Pit', 'The find could double the life of the mine.',
    P('Zebulon Mining said drilling at its northern pit found gold in 14 of 16 holes.', 'The find could double the life of the mine to 22 years, the company said.', 'Zebulon Mining plans to raise $40 million to build a second plant next year.')),
  story('business', 28, 'Coca-Cola Sales Rise as Volumes Stay Resilient', 'Price increases did not put shoppers off.',
    P('Coca-Cola said sales rose 6% last quarter as volumes stayed resilient despite price increases.', 'The company said its dividend remains attractive to long-term investors.', 'It expects sales to grow by about 5% next year.')),
];
// Prints tickers, as finance sites do.
const WIRE = [
  story('stocks', 2, 'Nvidia (NVDA) Stock Climbs 4.8% After Earnings Beat, Raised Guidance', 'A second write-up of the same results.', P('Nvidia beat estimates and raised guidance, sending the stock up 4.8%.', 'The company said demand for its newest accelerators is well ahead of supply.', 'Several analysts lifted their price targets after the results came out on Monday evening.')),
  story('stocks', 6, 'Analyst Raises Price Target on Nvidia (NASDAQ:NVDA), Sees 28% Upside', '', P('A top-rated analyst raised the price target on Nvidia and reiterated a Buy rating.', 'The new target implies 28% upside from current levels.', 'The analyst pointed to accelerating growth in networking and software as underappreciated catalysts.')),
  story('stocks', 20, 'Tesla (NASDAQ:TSLA) Hit with Class Action Lawsuit over Autopilot Claims', '', P('Investors filed a class action lawsuit alleging Tesla overstated what its driver-assistance software can do.', 'The company has not commented on the lawsuit, which was filed in a California court on Friday.', 'Lawyers for the investors want the case to cover everyone who bought shares in the past three years.')),
  story('stocks', 2, 'AMD (NASDAQ:AMD) Upgraded to Buy; Analyst Sees 35% Upside', 'The analyst expects market share gains in data-center chips.', P('AMD was upgraded to Buy with a price target implying 35% upside.', 'The analyst expects market share gains to continue next year as new chips arrive.', 'The stock is up 12% this month, helped by strong orders from cloud companies.')),
  story('stocks', 90, 'Tesla (NASDAQ:TSLA) Downgraded to Hold at Major Bank; Price Target Cut', 'The bank cited slowing growth and valuation concerns.', [], { missing: true }),
  story('stocks', 5, 'Super Micro (NASDAQ:SMCI) Tumbles on Delayed Annual Filing', 'The company delayed its annual report.', P('Super Micro shares tumbled after the company delayed its annual filing.', 'The delay renewed concerns about internal controls at the server maker.', 'The company said it needs two more weeks to finish the report.')),
];
// Not on the page at first: the tests publish it later.
const LATE = story('markets', 0.2, 'Johnson & Johnson Wins Approval for New Heart Device', 'Regulators cleared it three months early.',
  P('Johnson & Johnson won approval for a new heart device, three months earlier than expected.', 'The company expects strong demand from hospitals and will start sales in March.', 'Analysts called the approval a positive surprise and raised their sales forecasts.'));

const HOLDINGS = [['NVDA', 'Nvidia Corp'], ['AAPL', 'Apple Inc'], ['TSLA', 'Tesla Inc'], ['MSFT', 'Microsoft Corp'], ['KO', 'Coca-Cola Co'], ['JNJ', 'Johnson & Johnson']];
const broker = () => page('Positions', '', `<header><a href="/quote/IBM">IBM</a></header><main><h1>Positions</h1><table><thead><tr><th>Symbol</th><th>Name</th><th>Value</th></tr></thead><tbody>${HOLDINGS.map(([t, n], i) => `<tr><td>${i % 2 ? `<a href="/quote/${t}">${t}</a>` : `<b>${t}</b>`}</td><td>${n.replace('&', '&amp;')}</td><td>$1,000</td></tr>`).join('')}</tbody></table></main><aside><table><tr><td><a href="/quote/GME">GME</a></td></tr></table></aside>`);

const SITES = {
  'www.evilnews.test': { name: X('Evil <b>News</b>'), list: EVIL },
  'www.dailyledger.test': { name: 'The Daily Ledger', list: LEDGER },
  'www.wsj.com': { name: 'WSJ', list: PAY },
  'www.grumpynews.test': { name: 'Grumpy News', list: LEDGER, refuse: true },
  'www.marketpost.test': { name: 'Market Post', list: POST },
  'www.streetwire.test': { name: 'Street Wire', list: WIRE },
  'www.mybroker.test': { name: 'My Broker', list: [] },
};

function handleNews(u) {
  const url = new URL(u), site = SITES[url.hostname];
  if (!site) return { status: 404, body: '' };
  if (site.down) return { status: 403, body: '<title>Just a moment...</title>' };
  if (url.pathname === '/positions') return { body: broker() };
  if (url.pathname === '/') return { body: front(site.list, site.name) };
  const a = site.list.find(x => new URL(urlOf(x), url).pathname === url.pathname);
  if (site.refuse) return { status: 403, body: '<title>Access Denied</title>' };
  if (!a || a.missing) return { status: 404, body: page('Not found', '', '<h1>Not found</h1>') };
  return { body: article(a, site.name, site.list), delay: 60 };
}

module.exports = { handleNews, LEDGER, PAY, EVIL, POST, WIRE, LATE, HOLDINGS, SITES, urlOf, HOSTS: Object.keys(SITES) };
