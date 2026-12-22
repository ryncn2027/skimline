// Shared by the browser tests: starts Chromium with a copy of the extension on the made-up sites.
const fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const { handleNews, HOSTS } = require('./mock-news');
const SRC = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Chrome's own permission window cannot be clicked from a test, so the copy already holds the
// permission for the test sites and the panel's request for it is answered by a stand-in.
async function start({ scale = 1, change } = {}) {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'skimline-ext-')), file = path.join(ext, 'manifest.json');
  for (const f of fs.readdirSync(SRC)) if (!/^(\.git|test|docs|.*\.(zip|md))$/.test(f)) fs.cpSync(path.join(SRC, f), path.join(ext, f), { recursive: true });
  const m = JSON.parse(fs.readFileSync(file));
  m.host_permissions = HOSTS.map(h => `https://${h}/*`);
  if (change) change(m);
  fs.writeFileSync(file, JSON.stringify(m));
  // Chrome only keeps folder-loaded extensions on across a reload in Developer mode
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'skimline-'));
  fs.mkdirSync(path.join(profile, 'Default'));
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ extensions: { ui: { developer_mode: true } } }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, deviceScaleFactor: scale,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  const asked = [];
  await ctx.route(/^https:/, async r => { const u = r.request().url(); asked.push(u); const x = handleNews(u); if (x.delay) await sleep(x.delay); await r.fulfill({ status: x.status || 200, contentType: 'text/html; charset=utf-8', body: x.body }).catch(() => {}); });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  return { ctx, ext, asked, sw, url: `chrome-extension://${sw.url().split('/')[2]}/panel.html`, stop: async () => { await ctx.close(); fs.rmSync(ext, { recursive: true }); } };
}

// `allowed`: sites the person said yes to so far. window.__answer decides the next question.
const permissions = (allowed = []) => {
  window.__ok = new Set(JSON.parse(sessionStorage.ok || JSON.stringify(allowed))); window.__requests = []; window.__answer = true;
  const host = o => new URL(o.replace('*.', 'www.').replace('/*', '/')).hostname, keep = () => { sessionStorage.ok = JSON.stringify([...window.__ok]); };
  chrome.permissions.contains = async ({ origins }) => origins.every(o => window.__ok.has(host(o)));
  chrome.permissions.request = async ({ origins }) => { window.__requests.push(...origins); if (window.__answer) { origins.forEach(o => window.__ok.add(host(o))); keep(); } return window.__answer; };
  // The fake network needs a moment before it covers a new tab, so the tab gets its address a little later.
  const create = chrome.tabs.create.bind(chrome.tabs);
  chrome.tabs.create = async o => { if (!/^https:/.test(o.url)) return create(o); const t = await create({ ...o, url: 'about:blank' }); await new Promise(r => setTimeout(r, 400)); return chrome.tabs.update(t.id, { url: o.url }); };
  chrome.permissions.remove = async ({ origins }) => { origins.forEach(o => window.__ok.delete(host(o))); keep(); return true; };
};

module.exports = { start, permissions, sleep };
