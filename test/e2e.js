// End-to-end test: loads the unpacked extension in Chromium, serves a mock
// www.tipranks.com through request interception, runs both scans and checks the dashboard.
// Usage: node test/e2e.js [screenshotDir]
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const { handle } = require('./mock-site');

const EXT = path.resolve(__dirname, '..');
const SHOTS = process.argv[2];
const DONE = () => !document.querySelector('#scanBtn').classList.contains('busy') && /article/.test(document.querySelector('#status').textContent);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-skimmer-'));
  const ctx = await chromium.launchPersistentContext(userDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'],
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
  });
  const requests = [];
  await ctx.route('https://www.tipranks.com/**', async route => {
    const url = route.request().url();
    requests.push(url);
    const r = handle(url);
    if (r.delay) await sleep(r.delay);
    await route.fulfill({ status: r.status || 200, contentType: 'text/html; charset=utf-8', body: r.body });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = sw.url().split('/')[2];
  console.log('extension id', extId);

  const tr = await ctx.newPage();
  await tr.goto('https://www.tipranks.com/smart-portfolio/holdings');
  await sleep(500);

  const panel = await ctx.newPage();
  const consoleErrors = [];
  panel.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  panel.on('pageerror', e => consoleErrors.push(String(e)));
  await panel.setViewportSize({ width: 460, height: 1400 });
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForSelector('.empty-state');
  check(/What do you own/.test(await panel.textContent('.empty-state')) && await panel.evaluate(() => !S.holdings.length && !S.results.portfolio && S.settings.folder === 'News Skimmer'), 'a new person starts empty: no holdings, no results, a neutral notes folder');
  if (SHOTS) { await panel.setViewportSize({ width: 460, height: 640 }); await sleep(1300); await panel.screenshot({ path: path.join(SHOTS, 'welcome.png') }); await panel.setViewportSize({ width: 460, height: 1400 }); }
  await panel.fill('#firstTk', 'brk.b, ibm'); await panel.click('[data-act="first-tickers"]');
  await panel.reload(); await panel.waitForSelector('.empty-state');
  check(await panel.evaluate(() => S.holdings.join()) === 'BRK.B,IBM', 'their own tickers are remembered after closing the panel');
  await panel.click('#settingsBtn');
  check(/Remembers 2 holdings/.test(await panel.textContent('#memInfo')), 'Settings says what is remembered');
  await panel.evaluate(() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; }); await panel.click('#copyTk');
  check(await panel.evaluate(() => window.__copied) === 'BRK.B, IBM', 'tickers can be copied as a backup');
  await panel.click('#forgetBtn'); check(await panel.evaluate(() => S.holdings.length === 2), 'one click on Forget only asks');
  await panel.click('#forgetBtn'); await panel.waitForSelector('#firstTk');
  check(await panel.evaluate(async () => !S.holdings.length && !(await chrome.storage.local.get('holdings')).holdings), 'the second one forgets everything');

  // full-height shot with the gradient spanning the page, as it does in a real window
  const shot = async (name, width) => {
    await panel.setViewportSize({ width, height: 900 }); await sleep(150);
    const height = await panel.evaluate(() => { const m = document.querySelector('main'); return m.scrollHeight - m.clientHeight + innerHeight; });
    await panel.setViewportSize({ width, height: Math.ceil(height) }); await panel.mouse.move(0, 0);
    await panel.evaluate(() => { document.activeElement.blur(); document.querySelector('main').scrollTop = 0; }); await sleep(1300);
    await panel.screenshot({ path: path.join(SHOTS, name + '.png') });
  };

  // ---------- Portfolio scan (holdings auto-detected from the portfolio page) ----------
  const pagesAtStart = ctx.pages().length;
  let t0 = Date.now();
  await panel.click('#scanBtn');
  await panel.waitForFunction(() => /article/.test(document.querySelector('#status').textContent) && !document.querySelector('#scanBtn').classList.contains('busy'), null, { timeout: 30000 });
  const pfMs = Date.now() - t0;
  console.log('portfolio scan took', pfMs, 'ms;', await panel.textContent('#status'));

  const chips = await panel.$$eval('#chips .chip', els => els.map(e => e.firstChild.textContent));
  check(JSON.stringify(chips) === JSON.stringify(['NVDA', 'AAPL', 'TSLA', 'MSFT', 'KO', 'JNJ']), `holdings detected from table rows, nav/aside ignored: ${chips}`);
  const pos = await panel.$$eval('.cols .col:first-child .art .art-title', els => els.map(e => e.textContent));
  const neg = await panel.$$eval('.cols .col:last-child .art .art-title', els => els.map(e => e.textContent));
  const heads = await panel.$$eval('.stories .art-title', els => els.map(e => e.textContent));
  check(heads.length && !heads.some(t => /Premium|Ideas/.test(t)), 'labels inside a TipRanks link stay out of the headline');
  const lines = await panel.$$eval('.stories .gist', els => els.map(e => e.textContent));
  check(lines.length && !lines.some(t => /\.\.\.$/.test(t)), 'previews cut off mid-word are finished or trimmed ' + lines.filter(t => /\.\.\.$/.test(t)));
  console.log('  positive:', pos);
  console.log('  negative:', neg);
  check(pos.some(t => /Earnings Beat/.test(t)) && pos.some(t => /Dividend/.test(t)), 'good news lands in Positive');
  check(neg.some(t => /Deliveries Miss/.test(t)) && neg.some(t => /Class Action/.test(t)), 'bad news lands in Negative');
  check(!pos.concat(neg).some(t => /Palantir/.test(t)), 'sidebar story about a non-holding is filtered out of the portfolio');
  const allTitles = await panel.$$eval('.art .art-title', els => els.map(e => e.textContent));
  check(allTitles.some(t => /Coca-Cola/.test(t)), 'listing page that only ships __NEXT_DATA__ JSON is parsed');
  check(allTitles.some(t => /Export Curb/.test(t)), 'article whose body lives in __NEXT_DATA__ is included');
  const exportCard = await panel.$('.art:has(.art-title:text("Export Curb"))');
  const exportPending = exportCard ? await exportCard.$('.pending') : null;
  check(exportCard && !exportPending, 'Next.js article body was read (no "headline" tag)');
  const missing = await panel.$('.art:has(.art-title:text("Downgraded to Hold")) .pending');
  check(missing && (await missing.textContent()) === 'unread', '404 article still shows, scored from its headline, marked unread');
  const errs = await panel.textContent('main');
  check(/could not be read/.test(errs) && /jnj/i.test(await panel.$eval('details.section-note', d => d.textContent)), 'failed holding news page is reported');
  const forIt = await panel.$$eval('.fa .for .tk', els => els.map(e => e.textContent));
  const against = await panel.$$eval('.fa .against .tk', els => els.map(e => e.textContent));
  console.log('  going for it:', forIt, ' against it:', against);
  check(forIt.includes('AAPL') && against.includes('TSLA'), 'for/against lists make sense');
  check(/JNJ/.test(await panel.textContent('.brief > p')), 'summary names holdings with no news');
  const hero = await panel.textContent('.mood .gauge strong');
  console.log('  net tone', hero, '| summary:', await panel.textContent('.brief > p'));

  check(pos.filter(t => /Earnings Beat/.test(t)).length === 1 && /2 versions/.test(await panel.textContent('.art:has(.art-title:text("Earnings Beat"))')), 'the same story from two articles is merged');
  check(await panel.$('.since.muted'), 'a first scan says there is nothing to compare with yet');
  check(await panel.$eval('#newBtn', b => b.disabled), 'nothing is called new on a first scan');

  // expand an article in place
  await panel.click('.art:has(.art-title:text("Earnings Beat")) .art-title');
  check(await panel.$('.art.open-kp .kp li'), 'clicking an article expands key points in place');
  check(/Same story/.test(await panel.textContent('.art.open-kp')), 'the merged repeat is listed inside the story');
  check(ctx.pages().length === pagesAtStart, `no tabs were opened while scanning (${pagesAtStart} before, ${ctx.pages().length} after)`);

  // filter by ticker
  await panel.click('.tbl tr[data-tk="TSLA"] .tk');
  const filtered = await panel.$$eval('.art .art-title', els => els.map(e => e.textContent));
  check(filtered.length > 0 && filtered.every(t => /Tesla/.test(t)), 'clicking a ticker filters the articles');
  await panel.keyboard.press('Escape');

  // time window, topics and keyboard
  const count = () => panel.$$eval('.stories .art', els => els.length);
  const all = await count();
  await panel.click('[data-win="24h"]');
  const day = await count();
  check(day > 0 && day < all, `24h window narrows the stories (${all} to ${day})`);
  await panel.click('[data-win="all"]');
  await panel.click('[data-topic="Legal"]');
  const legal = await panel.$$eval('.stories .art .art-title', els => els.map(e => e.textContent));
  check(legal.length === 1 && /Class Action/.test(legal[0]), 'clicking a topic filters the stories');
  await panel.keyboard.press('Escape');
  check(await count() === all, 'Esc clears the filter');
  await panel.keyboard.press('j'); await panel.keyboard.press('j'); await panel.keyboard.press('Enter');
  check(await panel.evaluate(() => document.activeElement.matches('.art.open-kp') && document.activeElement === document.querySelectorAll('.art')[1]), 'J moves to the next story, Enter opens it in place, focus stays');
  await panel.keyboard.press('Enter');
  await panel.click('.first li:nth-child(2) .t');
  check(await panel.evaluate(() => document.activeElement.matches('.art.open-kp')), 'a "Read first" pick jumps to its story and expands it');

  // Obsidian: real clipboard write, link captured instead of launched
  await panel.evaluate(() => {
    const w = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async t => { await w(t); window.__copied = t; };
    chrome.tabs.update = async (id, o) => { window.__opened = o.url; };
  });
  await panel.click('#settingsBtn'); await panel.fill('#setVault', 'My Vault'); await panel.fill('#setFolder', 'Stocks/News'); await panel.click('#settingsBtn');
  await panel.click('[data-act="obsidian"]');
  await panel.waitForFunction(() => window.__opened, null, { timeout: 3000 });
  const [md, link] = await panel.evaluate(() => [window.__copied, window.__opened]);
  if (process.env.NOTE_OUT) fs.writeFileSync(process.env.NOTE_OUT, md);
  check(/^---\ntitle: Portfolio briefing/.test(md) && /## Read first/.test(md) && /\| JNJ \| - \| 0 \|/.test(md), 'Save to Obsidian copies a full Markdown briefing');
  check(/^obsidian:\/\/new\?file=Stocks%2FNews%2F\d{4}-\d\d-\d\d%20\d{4}%20Portfolio%20briefing&vault=My%20Vault&clipboard/.test(link), 'and hands it to the chosen vault and folder');
  await panel.reload(); await panel.waitForSelector('.hero');

  // second scan should be served from cache
  t0 = Date.now();
  const reqBefore = requests.length;
  await panel.keyboard.press('s');
  await panel.waitForFunction(() => /from cache|article/.test(document.querySelector('#status').textContent) && !document.querySelector('#scanBtn').classList.contains('busy'), null, { timeout: 30000 });
  await sleep(200);
  const articleFetches = requests.slice(reqBefore).filter(u => /\/news\/[a-z0-9-]{20,}/.test(u)).length;
  console.log('rescan took', Date.now() - t0, 'ms; article fetches on rescan:', articleFetches);
  check(articleFetches <= 1, 'rescan reuses cached article bodies (only the 404 is retried)');

  // pretend the first scan was five hours ago and two stories had not been out yet
  await panel.evaluate(async () => {
    const s = await chrome.storage.local.get(['history', 'seen']);
    s.history[0].t -= 5 * 3600e3; s.history[0].win.all.net -= 14; s.history[0].win.all.tk.TSLA = -20;
    Object.keys(s.seen).forEach(u => { if (!/analyst-raises|coca-cola/.test(u)) s.seen[u] -= 6 * 3600e3; });
    await chrome.storage.local.set({ history: s.history, seen: s.seen });
  });
  await panel.reload(); await panel.waitForSelector('.hero');
  await panel.keyboard.press('s'); await sleep(100); await panel.waitForFunction(DONE); await sleep(100);
  const since = await panel.textContent('.since');
  check(/Since 5h ago/.test(since) && /2 new stories/.test(since) && /tone\s*\u25b2\+14/.test(since) && /TSLA\s*\u25bc/.test(since), `the next scan says what changed: "${since}"`);
  await panel.keyboard.press('n');
  check(await count() === 2 && (await panel.$$('.stories .badge.new')).length === 2, 'New shows only the new stories');
  await panel.keyboard.press('Escape');
  if (SHOTS) {
    await shot('portfolio', 1240);
    await shot('portfolio-narrow', 460);
  }

  // switching view mid-scan must not mix the two result sets
  const before = await count();
  await panel.click('#settingsBtn'); await panel.click('#clearCacheBtn'); await panel.click('#settingsBtn');
  await panel.keyboard.press('s'); await sleep(250); await panel.keyboard.press('2');
  check(await panel.$('.empty-state') && await panel.$('#scanBtn.busy'), 'view can be switched while a scan runs');
  await panel.waitForFunction(DONE, null, { timeout: 30000 });
  check(await panel.$('.empty-state'), 'the finished portfolio scan does not leak into Market');
  await panel.keyboard.press('1');
  check(await count() === before, 'and the portfolio still has all its stories');

  // stop keeps what was read
  await panel.click('#settingsBtn'); await panel.click('#clearCacheBtn'); await panel.click('#settingsBtn');
  await panel.keyboard.press('s'); await sleep(400); await panel.keyboard.press('s');
  check(/Stopped/.test(await panel.textContent('#status')) && !(await panel.$('#scanBtn.busy')) && await count() > 0, 'Stop ends the scan and keeps the results');
  await panel.keyboard.press('s'); await sleep(100); await panel.waitForFunction(DONE, null, { timeout: 30000 });

  // the full-size button reuses an open dashboard, and two open panels stay in step
  const tabsNow = ctx.pages().length;
  await panel.click('#expandBtn'); await sleep(300);
  check(ctx.pages().length === tabsNow, 'full-size button reuses the dashboard tab that is already open');
  const second = await ctx.newPage();
  await second.goto(`chrome-extension://${extId}/panel.html`); await second.waitForSelector('.hero');
  await second.click('[data-win="24h"]'); await sleep(300);
  check(await panel.$eval('[data-win="24h"]', b => b.getAttribute('aria-pressed')) === 'true', 'a change in one open panel shows up in the other');
  await second.click('[data-win="all"]'); await sleep(200); await second.close(); await panel.bringToFront();

  // ---------- Market scan ----------
  await tr.goto('https://www.tipranks.com/news');
  await sleep(300);
  await panel.keyboard.press('2');
  await panel.waitForSelector('.empty-state');
  t0 = Date.now();
  await panel.click('#scanBtn');
  await panel.waitForFunction(() => /article/.test(document.querySelector('#status').textContent) && !document.querySelector('#scanBtn').classList.contains('busy'), null, { timeout: 30000 });
  console.log('market scan took', Date.now() - t0, 'ms;', await panel.textContent('#status'));
  const mv = await panel.$$eval('.movers .mv', cols => cols.map(c => [...c.querySelectorAll('.tk')].map(e => e.textContent)));
  console.log('  rising', mv[0], 'falling', mv[1], 'potential', mv[2]);
  check(mv[0].includes('PLTR') && mv[0].includes('NVDA'), 'rising movers found');
  check(mv[1].includes('INTC') && mv[1].includes('TSLA'), 'falling movers found');
  check(mv[2].includes('AMD'), 'potential (upgrade + upside) found');
  const allMarket = await panel.$$eval('.art .art-title', els => els.map(e => e.textContent));
  check(!allMarket.some(t => /^Unrelated$/.test(t)), 'category links and related-article stubs without real titles are skipped');
  check(allMarket.length >= 10, `market scan found ${allMarket.length} articles`);

  if (SHOTS) { await shot('market', 1240); await panel.setViewportSize({ width: 460, height: 1400 }); }

  // a Cloudflare challenge page is reported as such, not parsed as an article
  await panel.keyboard.press('1');
  await panel.click('#holdingsBtn'); await panel.fill('#addTk', 'CFX'); await panel.press('#addTk', 'Enter');
  await panel.click('#scanBtn');
  await panel.waitForFunction(() => !document.querySelector('#scanBtn').classList.contains('busy') && /bot check|article/.test(document.querySelector('#status').textContent + document.querySelector('#notice').textContent), null, { timeout: 30000 });
  const st = await panel.textContent('#notice');
  check(/bot check/.test(st), `bot-check page is detected and explained: "${st}"`);
  await panel.click('#chips [data-rm="CFX"]');

  // the daily stop keeps a TipRanks account under its limit of page views
  check(await panel.evaluate(() => S.reads.article.length > 10 && S.reads.list.length >= 6), 'pages read from TipRanks are counted');
  await panel.evaluate(async () => { S.cache = {}; await saveCache(); S.reads = { article: Array(58).fill(Date.now() - 3600e3).concat(Array(40).fill(Date.now() - 25 * 3600e3)), list: Array(57).fill(Date.now() - 1000) }; });
  requests.length = 0;
  await panel.click('#scanBtn'); await sleep(200); await panel.waitForFunction(() => !document.querySelector('#scanBtn').classList.contains('busy'), null, { timeout: 30000 });
  const spent = [requests.filter(u => /\/news\/[a-z0-9-]{20,}/.test(u)).length, requests.filter(u => /stock-news/.test(u)).length];
  check(spent[0] === 2 && spent[1] === 3 && /Daily stop/.test(await panel.textContent('#notice')), `it stops at 60 of each kind in 24 hours and says so (read ${spent[0]} articles and ${spent[1]} pages, reads older than a day do not count)`);

  // persisted results survive a reload
  await panel.reload();
  await panel.waitForSelector('.hero');
  check(true, 'last results are restored when the panel reopens');

  check(consoleErrors.length === 0, `no console errors${consoleErrors.length ? ': ' + consoleErrors.join(' | ') : ''}`);
  await ctx.close();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
