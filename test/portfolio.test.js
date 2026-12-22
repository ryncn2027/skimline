// Portfolio and Market end to end, fed by several made-up news sites. Usage: node test/portfolio.test.js [screenshotDir]
const path = require('path');
const { start, permissions, sleep } = require('./lib');
const { SITES, POST, WIRE, LATE, HOLDINGS, urlOf } = require('./mock-news');
const SHOTS = process.argv[2];
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failures++; };

(async () => {
  const { ctx, asked, url, stop } = await start({ scale: SHOTS ? 2 : 1 });
  const news = await ctx.newPage(), panel = await ctx.newPage(), errors = [];
  panel.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  panel.on('pageerror', e => errors.push(String(e)));
  await panel.setViewportSize({ width: 460, height: 1400 });
  await panel.addInitScript(permissions);
  await panel.goto(url); await panel.waitForSelector('.empty-state');
  const text = s => panel.textContent(s), press = k => panel.keyboard.press(k);
  const idle = async () => { await sleep(150); await panel.waitForFunction(() => !S.scanning && !SITE.reading, null, { timeout: 20000 }); await sleep(100); };
  const go = async u => { await news.goto(u); await panel.bringToFront(); await sleep(500); await idle(); };
  const titles = (at = '.stories') => panel.$$eval(`${at} .art-title`, x => x.map(e => e.textContent));
  const has = (list, re) => list.some(t => re.test(t));
  const articles = () => asked.filter(u => /\/20\d\d\/\d\d\//.test(u)).length;
  // full-height picture with the gradient spanning the page, as it does in a real window
  const shot = async (name, width, max) => {
    if (!SHOTS) return;
    await panel.setViewportSize({ width, height: 900 }); await sleep(150);
    const h = await panel.evaluate(() => { const m = document.querySelector('main'); m.scrollTop = 0; document.activeElement.blur(); return m.scrollHeight - m.clientHeight + innerHeight; });
    await panel.setViewportSize({ width, height: Math.min(max || 4000, Math.ceil(h)) }); await panel.mouse.move(0, 0); await sleep(1300);
    await panel.screenshot({ path: path.join(SHOTS, name + '.png') }); await panel.setViewportSize({ width: 460, height: 1400 });
  };

  // ---------- a new person, before any site was skimmed
  check(await panel.evaluate(() => S.view === 'site' && !S.holdings.length && !Object.keys(S.pool).length && S.settings.folder === 'Skimline'), 'a new person starts on News, with no holdings, no stories and a neutral notes folder');
  await press('3'); check(/Skim a news site first/.test(await text('.empty-state')) && await panel.$eval('#tools', e => e.hidden), 'Market asks for a site instead of showing zeros'); await shot('empty-market', 660);
  await press('2'); check(/What do you own/.test(await text('.empty-state')), 'Portfolio asks what you own'); await shot('welcome', 460);
  await panel.fill('#firstTk', 'brk.b, Coca-Cola, zbmx'); await panel.click('[data-act="first-tickers"]');
  check(await panel.evaluate(() => S.holdings.join()) === 'BRK.B,KO,ZBMX', 'tickers and company names both work');
  await panel.click('#holdingsBtn');
  check(/does not know the name for ZBMX/.test(await text('#nameHelp')), 'it says when it does not know a company');
  await panel.fill('#addTk', 'ZBMX = Zebulon Mining'); await panel.press('#addTk', 'Enter');
  check(await panel.$eval('#nameHelp', e => e.hidden), 'and you can teach it the name');
  await panel.reload(); await panel.waitForSelector('.empty-state');
  check(await panel.evaluate(() => S.view === 'portfolio' && S.holdings.length === 3 && S.names.ZBMX === 'Zebulon Mining') && /Now skim a news site/.test(await text('.empty-state')), 'all remembered after closing the panel; next it asks for a news site');
  await panel.click('#settingsBtn');
  check(/Remembers 3 holdings/.test(await text('#memInfo')), 'Settings says what is remembered');
  await panel.evaluate(() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; }); await panel.click('#copyTk');
  check(await panel.evaluate(() => window.__copied) === 'BRK.B, KO, ZBMX', 'tickers can be copied as a backup');
  await panel.click('#forgetBtn'); check(await panel.evaluate(() => S.holdings.length === 3), 'one click on Forget only asks');
  await panel.click('#forgetBtn'); await sleep(300); await panel.waitForSelector('.empty-state');
  check(await panel.evaluate(async () => !S.holdings.length && !Object.keys(S.names).length && !(await chrome.storage.local.get('holdings')).holdings), 'the second one forgets everything');

  // ---------- holdings from the page of a broker
  await go('https://www.mybroker.test/positions'); await press('2');
  await panel.evaluate(() => { window.__answer = false; }); await panel.click('[data-act="detect"]'); await sleep(200);
  check(/unless you allow it/.test(await text('#notice')) && await panel.evaluate(() => !S.holdings.length), 'reading a broker page needs your yes');
  await panel.evaluate(() => { window.__answer = true; }); await panel.click('[data-act="detect"]'); await panel.waitForSelector('#chips .chip');
  check(await panel.evaluate(() => S.holdings.join()) === HOLDINGS.map(h => h[0]).join(), 'holdings come from its table, menus and side lists ignored');
  check(await panel.evaluate(() => ![...window.__ok].includes('www.mybroker.test')), 'and the permission is given back right away');
  await panel.click('#holdingsBtn');

  // ---------- one site
  const skim = async host => { await press('1'); await go(`https://${host}/`); await panel.click('.empty-state .primary'); await panel.waitForSelector('.hero'); await idle(); };
  const tabs = ctx.pages().length;
  await skim('www.marketpost.test'); await press('2'); await panel.waitForSelector('.hero');
  const own = await titles();
  check(own.length === 5 && has(own, /Nvidia/) && has(own, /Coca-Cola/) && !has(own, /Palantir|Senate|Fed|Zebulon/), `Portfolio finds your companies by name, on a site that never prints a ticker (${own.length})`);
  check(/^From Market Post/.test((await text('.sources')).trim()), 'and says where the news is from: ' + (await text('.sources')).replace(/\s+/g, ' ').trim());
  check(!await panel.$('.since:not(.muted)') && await panel.$eval('#newBtn', b => b.disabled), 'a first skim has nothing to compare with and calls nothing new');
  check(/JNJ/.test(await text('.brief > p')), 'the summary names holdings without news');

  // ---------- a second site joins in
  await skim('www.streetwire.test'); await press('2'); await panel.waitForSelector('.hero');
  const pos = await titles('.col.pos'), neg = await titles('.col.neg');
  check(has(pos, /Earnings Beat/) && has(pos, /Dividend/) && has(neg, /Deliveries Miss/) && has(neg, /Class Action/), 'good and bad news from both sites, side by side');
  const both = await text('.art:has(.art-title:text("Earnings Beat"))');
  check(pos.filter(t => /Earnings Beat/.test(t)).length === 1 && /2 versions/.test(both), 'the same story on two sites is merged');
  check(/Street Wire/.test(await text('.cols')) && /Market Post/.test(await text('.cols')), 'every story names its site');
  check(!(await text('main')).match(/tipranks/i) && !(await panel.content()).match(/tipranks/i), 'no site is built in anywhere on the screen');
  const forIt = await panel.$$eval('.fa .for .tk', x => x.map(e => e.textContent)), against = await panel.$$eval('.fa .against .tk', x => x.map(e => e.textContent));
  check(forIt.includes('AAPL') && forIt.includes('NVDA') && against.includes('TSLA'), `for ${forIt} / against ${against}`);
  check(/Headline/.test(await text('.art:has(.art-title:text("Downgraded to Hold"))')), 'an article that will not load is scored from its headline and says so');
  check(ctx.pages().length === tabs, 'no tabs were opened');

  await panel.click('.art:has(.art-title:text("Earnings Beat")) .art-title');
  check(await panel.$('.art.open-kp .kp li') && /Same story/.test(await text('.art.open-kp')), 'a click opens key points and lists the merged repeat');
  await panel.click('.tbl tr[data-tk="TSLA"] .tk');
  check((await titles()).length === 3 && (await titles()).every(t => /Tesla/.test(t)), 'clicking a ticker filters the stories'); await press('Escape');
  const count = async () => (await titles()).length, all = await count();
  await panel.click('[data-win="24h"]'); const day = await count();
  check(day > 0 && day < all, `24h narrows the stories (${all} to ${day})`); await panel.click('[data-win="all"]');
  await panel.click('[data-topic="Legal"]'); check(/Class Action/.test((await titles()).join()) && await count() === 1, 'topics filter the stories');
  await press('Escape'); check(await count() === all, 'Esc clears the filter');
  await press('j'); await press('j'); await press('Enter');
  check(await panel.evaluate(() => document.activeElement.matches('.art.open-kp') && document.activeElement === document.querySelectorAll('.art')[1]), 'J moves on, Enter opens, focus stays'); await press('Enter');
  await panel.click('.first li:nth-child(2) .t'); check(await panel.evaluate(() => document.activeElement.matches('.art.open-kp')), 'a "Read first" pick jumps to its story');

  // ---------- Obsidian
  await panel.evaluate(() => { navigator.clipboard.writeText = async t => { window.__copied = t; }; window.__update = chrome.tabs.update; chrome.tabs.update = async (id, o) => { window.__opened = o.url; }; });
  await panel.click('#settingsBtn'); await panel.fill('#setVault', 'My Vault'); await panel.fill('#setFolder', 'Stocks/News'); await panel.click('#settingsBtn');
  await panel.click('[data-act="obsidian"]'); await panel.waitForFunction(() => window.__opened);
  const [md, link] = await panel.evaluate(() => [window.__copied, window.__opened]);
  check(/^---\ntitle: Portfolio briefing/.test(md) && /news\/briefing/.test(md) && /\), Market Post/.test(md) && /\| JNJ \| - \| 0 \|/.test(md), 'the briefing saves as a note that names the sites');
  check(/^obsidian:\/\/new\?file=Stocks%2FNews%2F.*Portfolio%20briefing&vault=My%20Vault&clipboard/.test(link), 'into the chosen vault and folder');
  await panel.evaluate(() => { chrome.tabs.update = window.__update; });

  // ---------- Market: the same stories, seen from the other side
  await press('3'); await panel.waitForSelector('.movers');
  const mv = await panel.$$eval('.movers .mv, .movers > *', c => c.map(x => [...x.querySelectorAll('.tk')].map(e => e.textContent)));
  check(mv[0].includes('PLTR') && mv[1].includes('INTC') && mv[1].includes('TSLA') && mv[2].includes('AMD'), `rising ${mv[0]} / falling ${mv[1]} / potential ${mv[2]}`);
  check(has(await titles(), /Fed Holds/) && !has(await titles(), /Senate/), 'market news without a ticker is in, politics is not');
  await panel.click('.sources [data-src="marketpost.test"]');
  check(await panel.evaluate(() => S.view === 'site' && SITE.shown === 'marketpost.test'), 'a click on a source shows that site');

  // ---------- five hours later
  const later = () => panel.evaluate(async () => {
    S.history.forEach(h => { h.t -= 5 * 3600e3; }); S.history.filter(h => h.key === 'portfolio').forEach(h => { h.win.all.net -= 14; h.win.all.tk.TSLA = -20; });
    Object.values(S.pool).forEach(s => { s.first -= 6 * 3600e3; }); await store({ history: S.history, pool: S.pool });
  });
  await later(); SITES['www.marketpost.test'].list = [LATE, ...POST];
  await go('https://www.marketpost.test/'); await press('2'); asked.length = 0;
  await press('s'); await idle();
  check(articles() <= 2 && !asked.some(u => /streetwire/.test(u)), `S skims the site that is open, and only what is new on it (${articles()} read)`);
  const since = await text('.since');
  check(/Since 5h ago/.test(since) && /1 new story/.test(since) && /tone/.test(since) && /TSLA\s*\u25bc/.test(since), `and says what changed: "${since}"`);
  await press('n'); check(await count() === 1 && /Johnson/.test((await titles()).join()), 'New shows only the new story'); await press('n');

  // ---------- pictures
  if (SHOTS) { await panel.reload(); await panel.waitForSelector('.hero'); await shot('portfolio', 1240); await shot('portfolio-narrow', 460); await shot('portfolio-660', 660); await press('3'); await shot('market', 1240); await shot('market-660', 660); await panel.click('#settingsBtn'); await shot('settings', 460); await panel.click('#settingsBtn'); await press('2'); }

  // ---------- all sites at once, one of them not open
  asked.length = 0; const seen = []; const spy = p => seen.push(p); ctx.on('page', spy);
  const before = ctx.pages().length, where = news.url();
  await panel.click('[data-act="refresh-all"]'); await idle();
  ctx.off('page', spy);
  check(seen.length === 1 && ctx.pages().length === before && news.url() === where, `"Refresh all" uses one background tab, closes it and leaves your page alone (${seen.length} opened)`);
  check(asked.some(u => u === 'https://www.streetwire.test/') && /from 2 sites/.test(await text('#status')), 'and covers the site that was not open: ' + await text('#status'));

  // ---------- a site that blocks or is empty never costs you earlier stories
  const kept = await count();
  SITES['www.marketpost.test'].down = true; await news.reload().catch(() => {}); await sleep(300);
  await press('s'); await idle();
  check(await count() === kept && /Could not skim Market|Could not skim marketpost/i.test(await text('#notice')) && /earlier stories are kept/.test(await text('#notice')), 'a blocked site is reported and nothing is lost: ' + await text('#notice'));
  await panel.evaluate(() => setNotice('')); delete SITES['www.marketpost.test'].down;
  await go('https://www.mybroker.test/positions'); await press('s'); await sleep(300);
  check(/None of your news sites is open/.test(await text('#notice')) && await count() === kept, 'S with no site open explains what to do'); await panel.evaluate(() => setNotice(''));

  // ---------- a page that has been open for hours
  await go('https://www.streetwire.test/');
  await panel.evaluate(async () => { const id = SITE.page.tabId; await askReader(id, { type: 'ns-collect' }); await chrome.scripting.executeScript({ target: { tabId: id }, func: () => { Object.defineProperty(performance, 'timeOrigin', { value: Date.now() - 3 * 3600e3 }); } }); });
  const fresh = { ...LATE, h: 'Microsoft (MSFT) Raises Prices for Office Plans in Spring', slug: 'microsoft-msft-raises-prices-for-office-plans-in-spring', at: '', s: 'stocks' };
  SITES['www.streetwire.test'].list = [fresh, ...WIRE]; await press('s'); await idle();
  check(has(await titles(), /Office Plans/), 'new headlines are found without reloading your tab');

  // ---------- reading an article while Portfolio is on screen
  await panel.evaluate(u => { const k = Object.keys(S.pool).find(x => x.includes(u)); delete S.pool[k]; render(); }, POST[3].slug);
  check(!has(await titles(), /Dividend/), '(story removed for the next check)');
  await go('https://www.marketpost.test' + urlOf(POST[3])); check(has(await titles(), /Dividend/), 'an article you open yourself joins your portfolio news');
  await panel.click('.art:has(.art-title:text("Deliveries Miss")) .open'); await sleep(600);
  check(news.url().includes(POST[2].slug) && ctx.pages().length === before, 'a story opens in the tab next to the panel'); await panel.bringToFront(); await idle();

  // ---------- adding a holding later, holdings first, daily stop, stop button
  await panel.click('#holdingsBtn'); await panel.fill('#addTk', 'ZBMX = Zebulon Mining, Palantir'); await panel.press('#addTk', 'Enter'); await panel.click('#holdingsBtn');
  check(has(await titles(), /Zebulon/) && has(await titles(), /Palantir/), 'a holding you add later finds the stories that are already here');
  const reset = () => panel.evaluate(async () => { S.pool = {}; S.sites = {}; S.reads = {}; S.settings.siteMax = 3; await store({ pool: {}, sites: {}, reads: {} }); });
  await reset(); await press('1'); await go('https://www.marketpost.test/'); await panel.click('.empty-state .primary'); await panel.waitForSelector('.hero'); await idle();
  check(await panel.evaluate(() => { const r = S.sites['marketpost.test'].stories.filter(a => a.read); return r.length === 3 && r.every(a => companiesIn(a).focus.some(t => S.holdings.includes(t))); }), 'with room for three, stories about your holdings are read first');
  await panel.evaluate(async () => { S.settings.siteMax = 15; S.sites = {}; S.reads['marketpost.test'] = Array(58).fill(Date.now() - 3600e3).concat(Array(20).fill(Date.now() - 25 * 3600e3)); render(); });
  asked.length = 0; await press('s'); await idle();
  check(articles() === 2 && /Daily stop/.test(await text('.section-note')), `no more than 60 articles a day from one site (${articles()} read, then it stops)`);
  await reset(); await panel.evaluate(() => { S.settings.siteMax = 15; }); await press('s'); await sleep(350); await press('2'); await press('s'); await sleep(100);
  check(/Stopped/.test(await text('#status')) && !await panel.$('#scanBtn.busy') && await count() > 0, 'Stop ends a skim and keeps what was read');

  // ---------- two panels, and tidying up
  const second = await ctx.newPage(); await second.addInitScript(permissions, ['www.marketpost.test']); await second.goto(url); await second.waitForSelector('.hero');
  await second.click('[data-win="24h"]'); await sleep(300);
  check(await panel.$eval('[data-win="24h"]', b => b.getAttribute('aria-pressed')) === 'true', 'a change in one open panel shows up in the other'); await second.click('[data-win="all"]'); await sleep(200); await second.close(); await panel.bringToFront();
  await panel.click('#settingsBtn'); await panel.click('#clearBtn'); await sleep(300);
  check(await panel.evaluate(() => !Object.keys(S.pool).length && S.holdings.length === 8) && /Now skim a news site/.test(await text('.empty-state')), 'Clear stories keeps your holdings');
  check(!errors.length, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await stop();
  console.log(failures ? `\n${failures} check(s) failed` : '\nall portfolio and market checks passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
