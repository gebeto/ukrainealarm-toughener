const DEFAULTS = { enabled: true, volume: 0.6 };
const $ = (id) => document.getElementById(id);

async function init() {
  // The location now comes from the map's radar; drop the old setting.
  chrome.storage.local.remove('manualLocation');
  const s = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  $('enabled').checked = s.enabled;
  $('volume').value = String(s.volume);

  $('enabled').addEventListener('change', () => chrome.storage.local.set({ enabled: $('enabled').checked }));
  $('volume').addEventListener('input', () => chrome.storage.local.set({ volume: Number($('volume').value) }));
}

init();
