(function () {
  const host = location.hostname;
  const site = host === 'tver.jp' || host.endsWith('.tver.jp') ? 'tver'
    : host === 'www.youtube.com' || host === 'youtube.com' ? 'youtube'
    : host === 'www.netflix.com' || host === 'netflix.com' ? 'netflix'
    : host === 'abema.tv' || host.endsWith('.abema.tv') ? 'abema'
    : host === 'bilibili.com' || host.endsWith('.bilibili.com') ? 'bilibili'
    : null;
  if (!site) return;

  const key = 'settings.' + site;
  let preservePitch = true;

  function applyPitch(video) {
    if (!(video instanceof HTMLVideoElement)) return;
    for (const property of ['preservesPitch', 'webkitPreservesPitch', 'mozPreservesPitch']) {
      try {
        if (property in video) video[property] = preservePitch;
      } catch (error) {
        console.debug('音程設定を適用できませんでした。', error);
      }
    }
  }

  function applyToNode(node) {
    if (!(node instanceof Element)) return;
    if (node instanceof HTMLVideoElement) applyPitch(node);
    for (const video of node.querySelectorAll('video')) applyPitch(video);
  }

  function applyAll() {
    for (const video of document.querySelectorAll('video')) applyPitch(video);
  }

  async function loadSettings() {
    try {
      const values = await chrome.storage.sync.get(key);
      preservePitch = values[key]?.preservesPitch !== false;
      applyAll();
    } catch (error) {
      console.warn('音程設定を読み込めませんでした。', error);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes[key]) return;
    preservePitch = changes[key].newValue?.preservesPitch !== false;
    applyAll();
  });

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) applyToNode(node);
    }
  });
  observer.observe(document, { childList: true, subtree: true });

  for (const event of ['loadedmetadata', 'ratechange', 'play']) {
    document.addEventListener(event, (event) => applyPitch(event.target), true);
  }

  loadSettings();
})();
