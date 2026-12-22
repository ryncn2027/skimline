// Clicking the toolbar icon (or Alt+Shift+K) opens the side panel instead of a popup.
const openOnClick = () => chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
openOnClick();
chrome.runtime.onInstalled.addListener(openOnClick);

// Chrome does not notice when the files of a "Load unpacked" extension change. So when the
// panel closes, compare the version on disk with the one running and reload if it is newer.
async function updateIfIdle() {
  const disk = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then(r => r.json()).catch(() => null);
  if (!disk || disk.version === chrome.runtime.getManifest().version) return;
  const open = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL', 'TAB'] });
  if (!open.length) chrome.runtime.reload();
}
chrome.runtime.onMessage.addListener(msg => { if (msg && msg.type === 'panel-closed') setTimeout(updateIfIdle, 500); });
chrome.runtime.onStartup.addListener(updateIfIdle);
