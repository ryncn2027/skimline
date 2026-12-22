// Updating: "Update now", the update on closing the panel, and what older versions left behind.
// Usage: node test/update.test.js
const fs = require('fs'), path = require('path');
const { start, sleep } = require('./lib');
let bad = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) bad++; };

(async () => {
  const { ctx, ext, sw, url, stop } = await start();
  const setVersion = v => { const f = path.join(ext, 'manifest.json'), m = JSON.parse(fs.readFileSync(f)); m.version = v; fs.writeFileSync(f, JSON.stringify(m)); };
  const open = async () => { for (let i = 0; ; i++) { const p = await ctx.newPage(); try { await p.goto(url); await p.waitForSelector('#main > *', { timeout: 2000 }); return p; } catch (e) { await p.close(); if (i > 10) throw e; await sleep(300); } } };
  const version = p => p.evaluate(() => chrome.runtime.getManifest().version);
  const skim = async p => { await p.keyboard.press('1'); await sleep(400); await p.click('#scanBtn'); await p.waitForFunction(() => !S.scanning && /stor/.test(document.querySelector('#status').textContent), null, { timeout: 15000 }); return p.textContent('#status'); };

  const news = await ctx.newPage(); await news.goto('https://www.marketpost.test/');
  let p = await open();
  // what 3.x left behind: results of one built-in site, and a site skimmed with "Any site"
  const story = { url: 'https://www.streetwire.test/2026/12/20/stocks/nvidia-raises-its-outlook-for-next-year', title: 'Nvidia Raises Its Outlook for Next Year', teaser: '', ts: Date.now() - 864e5, section: '', tldr: 'Orders are well ahead of supply.', points: ['Nvidia raised its outlook after strong orders.'], next: '', words: 300, read: true, locked: false, error: '', at: Date.now() - 864e5, label: 'pos', topic: 'Markets' };
  const before = async (fill, arg) => { await p.goto('about:blank'); await sw.evaluate(fill, arg); await p.goto(url); await p.waitForSelector('#main > *'); await sleep(200); };
  await before(async story => { await chrome.storage.local.clear(); await chrome.storage.local.set({ memory: 1, view: 'market', holdings: ['KO', 'NVDA'], history: [{ key: 'market', t: 1, win: {} }], seen: { x: 1 }, artCache: { x: { t: 1 } }, reads: { article: [1], list: [] },
    settings: { folder: 'My notes', vault: 'V', maxArticles: 40, tickerTemplate: 'https://old.test/{ticker}', readBehind: { 'streetwire.test': true }, window: '7d' }, results: { market: { v: 2, articles: [], scannedAt: 1 }, portfolio: null },
    sites: { 'streetwire.test': { v: 1, host: 'streetwire.test', name: 'streetwire.test', url: 'https://www.streetwire.test/', at: Date.now() - 864e5, lead: 1, stories: [story] } } }); }, story);
  check(await p.evaluate(() => S.holdings.join() === 'KO,NVDA' && S.settings.folder === 'My notes' && S.settings.vault === 'V' && S.settings.readBehind['streetwire.test'] === true && S.settings.window === '7d'), 'holdings, notes folder and choices per site carry over from 3.x');
  check(await p.evaluate(async () => !('tickerTemplate' in S.settings) && !('maxArticles' in S.settings) && !Object.keys(await chrome.storage.local.get(['results', 'artCache', 'seen'])).length), 'settings and results of the old built-in site are gone');
  check(await p.evaluate(() => S.view === 'market' && S.analysis && S.analysis.byTicker[0].ticker === 'NVDA'), 'stories skimmed before the update already show up in Market');
  await before(async () => { await chrome.storage.local.clear(); await chrome.storage.local.set({ holdings: ['KO', 'TSLA'], settings: { theme: 'light' } }); });
  check(await p.evaluate(() => S.holdings.length === 2 && !('theme' in S.settings) && /Briefings$/.test(S.settings.folder)), 'version 1 and 2 carry over too, with notes going where they went before');

  check(/stories from Market Post/.test(await skim(p)), 'skimming works before the update');
  check(await p.$eval('#updateBar', e => e.hidden), 'no update offered when nothing changed');
  setVersion('9.0.1');
  await p.reload(); await p.waitForSelector('#updateBar:not([hidden])');
  check(/9\.0\.1/.test(await p.textContent('#updateBar')), 'a newer version in the folder is offered');
  await p.click('#updateBtn').catch(() => {}); await sleep(800);
  p = await open();
  check(await version(p) === '9.0.1' && await p.evaluate(() => S.holdings.length === 2 && Object.keys(S.pool).length >= 10), '"Update now" loads it, with holdings and stories intact');
  const st = await skim(p);
  check(/stories from/.test(st), `the news tab that was already open still skims: "${st}"`);
  setVersion('9.0.2');
  await p.goto('about:blank'); await p.close(); await sleep(1500); // closing the panel is enough
  p = await open();
  check(await version(p) === '9.0.2', 'closing the panel applies the next update by itself');
  await stop();
  console.log(bad ? `${bad} failed` : 'all update checks passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
