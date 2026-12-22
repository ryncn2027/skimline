// Three made-up news sites for the tests. The Daily Ledger is an ordinary site, "wsj.com" stands
// in for a subscription site (invented text, nothing from the real one), and Grumpy News refuses.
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
const day = '2026/12/21';
const page = (title, head, body, extra) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}<style>body{font:16px Georgia;margin:20px;max-width:900px}h2{font-size:30px}h3{font-size:19px}.gone{display:none}</style></head><body><nav><a href="/politics">Politics</a> <a href="/business">Business</a> <a href="/${day}/business/this-link-sits-in-the-menu-only">Menu link that is not a story</a></nav>${body}<footer><a href="/about/our-history-and-our-people-today">About our history and people</a></footer>${extra || ''}</body></html>`;
const urlOf = a => `/${day}/${a.s}/${a.slug}`;

function article(a, site) {
  const ld = { '@type': 'NewsArticle', headline: a.h, datePublished: '2026-12-21T09:30:00Z', isAccessibleForFree: !a.paid, ...(a.paid ? { hasPart: [{ '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paid' }] } : {}) };
  const head = `<meta property="og:type" content="article"><meta property="og:site_name" content="${site}"><meta property="og:title" content="${a.h} - ${site}"><meta name="description" content="${a.d}">${a.sec ? `<meta property="article:section" content="${a.sec}">` : ''}<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
  // paid text is in the page but hidden, as on real sites that only cover it up
  const body = a.t.map((p, i) => `<p${a.paid && i > 1 ? ` class="paid${a.shown ? '' : ' gone'}"` : ''}>${p}</p>`).join('');
  return page(`${a.h} - ${site}`, head, `<main><article><h1>${a.h}</h1><p class="by">By Sam Porter</p>${body}</article><aside><h4>Most read</h4>${LEDGER.slice(1, 3).map(x => `<a href="${urlOf(x)}">${x.h}</a>`).join('')}</aside></main>`);
}

function front(list, site) {
  const card = (a, i) => `<div class="card"><a href="${urlOf(a)}?ref=home"><img alt=""></a><h${i ? 3 : 2}><a href="${urlOf(a)}?ref=home">${a.h}</a></h${i ? 3 : 2}>${a.d ? `<p>${a.d}</p>` : ''}<a href="${urlOf(a)}#comments">12</a></div>`;
  return page(site, '<meta property="og:type" content="website">', `<main>${list.map(card).join('')}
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

const SITES = {
  'www.evilnews.test': { name: X('Evil <b>News</b>'), list: EVIL },
  'www.dailyledger.test': { name: 'The Daily Ledger', list: LEDGER },
  'www.wsj.com': { name: 'WSJ', list: PAY },
  'www.grumpynews.test': { name: 'Grumpy News', list: LEDGER, refuse: true },
};

function handleNews(u) {
  const url = new URL(u), site = SITES[url.hostname];
  if (!site) return { status: 404, body: '' };
  if (url.pathname === '/') return { body: front(site.list, site.name) };
  const a = site.list.find(x => new URL(urlOf(x), url).pathname === url.pathname);
  if (site.refuse) return { status: 403, body: '<title>Access Denied</title>' };
  if (!a || a.missing) return { status: 404, body: page('Not found', '', '<h1>Not found</h1>') };
  return { body: article(a, site.name), delay: 60 };
}

module.exports = { handleNews, LEDGER, PAY, EVIL, urlOf, HOSTS: Object.keys(SITES) };
