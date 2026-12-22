// Checks that new files in the extension's folder reach Chrome by themselves, that old saved
// data survives, and that an already open TipRanks tab keeps working. Usage: node test/update.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const { handle } = require('./mock-site');
const SRC = path.resolve(__dirname, '..');
let bad = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) bad++; };

(async () => {
  const EXT = fs.mkdtempSync(path.join(os.tmpdir(), 'news-skimmer-ext-'));
  for (const f of ['manifest.json', 'background.js', 'content.js', 'panel.html', 'panel.css', 'panel.js', 'sites.js', 'reader.js', 'lib', 'icons', 'fonts']) fs.cpSync(path.join(SRC, f), path.join(EXT, f), { recursive: true });
  const setVersion = v => { const p = path.join(EXT, 'manifest.json'); const m = JSON.parse(fs.readFileSync(p)); m.version = v; fs.writeFileSync(p, JSON.stringify(m)); };
  setVersion('9.0.0');
  // Chrome only keeps folder-loaded extensions enabled across a reload in Developer mode
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'news-skimmer-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  if (!process.env.DEV_MODE_OFF) fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ extensions: { ui: { developer_mode: true } } }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  await ctx.route('https://www.tipranks.com/**', r => { const x = handle(r.request().url()); return r.fulfill({ status: x.status || 200, contentType: 'text/html', body: x.body }); });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const url = `chrome-extension://${sw.url().split('/')[2]}/panel.html`;
  const open = async () => { for (let i = 0; ; i++) { const p = await ctx.newPage(); try { await p.goto(url); await p.waitForSelector('#main > *', { timeout: 2000 }); return p; } catch (e) { await p.close(); if (i > 10) throw e; await new Promise(r => setTimeout(r, 300)); } } };
  const version = p => p.evaluate(() => chrome.runtime.getManifest().version);
  const scan = async p => { await p.click('#scanBtn'); await p.waitForFunction(() => !document.querySelector('#scanBtn').classList.contains('busy') && document.querySelector('#status').textContent.length > 0, null, { timeout: 20000 }); return p.textContent('#status'); };

  const tr = await ctx.newPage();
  await tr.goto('https://www.tipranks.com/smart-portfolio/holdings'); await tr.waitForTimeout(300);
  let p = await open();
  // what version 1 left behind
  await p.evaluate(async () => { await chrome.storage.local.set({ holdings: ['KO', 'TSLA'], settings: { theme: 'light', maxArticles: 40 }, results: { portfolio: { articles: [{ url: 'x', title: 'old' }], scannedAt: 1 }, market: null } }); await chrome.storage.local.remove('memory'); });
  await p.reload(); await p.waitForSelector('.empty-state');
  check(await p.evaluate(() => S.holdings.join() === 'KO,TSLA' && S.settings.maxArticles === 40 && !('theme' in S.settings)), 'version 1 holdings and settings carry over, the old theme and old results are dropped');
  check(await p.evaluate(() => S.settings.folder) === 'Projects/TipRanks News Skimmer/Briefings', 'and notes keep going to the folder they went to before');
  check(/articles in/.test(await scan(p)), 'scan works before the update');
  check(await p.$eval('#updateBar', e => e.hidden), 'no update offered when nothing changed');

  setVersion('9.0.1');
  await p.reload(); await p.waitForSelector('#updateBar:not([hidden])');
  check(/9\.0\.1/.test(await p.textContent('#updateBar')), 'a newer version in the folder is offered');
  await p.click('#updateBtn').catch(() => {});
  await tr.waitForTimeout(800);
  p = await open();
  check(await version(p) === '9.0.1', '"Update now" loads it');
  check(await p.evaluate(() => S.holdings.length === 2 && !!S.results.portfolio), 'holdings and results survive the update');
  const st = await scan(p);
  check(/articles in/.test(st), `the TipRanks tab that was already open still scans: "${st}"`);

  setVersion('9.0.2');
  await p.goto('about:blank'); await p.close(); // closing the panel is enough
  await tr.waitForTimeout(1500);
  p = await open();
  check(await version(p) === '9.0.2', 'closing the panel applies the next update by itself');
  await ctx.close(); fs.rmSync(EXT, { recursive: true });
  console.log(bad ? `${bad} failed` : 'all update checks passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
