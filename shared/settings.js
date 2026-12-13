(function () {
  const speedDefaults = {
    wheelStep: 0.1,
    minSpeed: 0.1,
    maxSpeed: 5.0,
    defaultSpeed: 1.0,
    reverseWheel: false,
    preservesPitch: true,
  };

  const overlayDefaults = {
    ...speedDefaults,
    autoHideSeconds: 2,
    tooltipOpacity: 0.85,
    volumeTooltipOpacity: 0.85,
    volumeStep: 0.05,
  };
  const videoOverlayDefaults = {
    ...speedDefaults,
    autoHideSeconds: 2,
    tooltipOpacity: 0.85,
    positionX: 0,
    positionY: 0,
  };

  const defaults = {
    tver: overlayDefaults,
    youtube: speedDefaults,
    netflix: overlayDefaults,
    abema: { ...videoOverlayDefaults },
    bilibili: { ...videoOverlayDefaults },
  };

  function storageKey(site) {
    return `settings.${site}`;
  }

  function withDefaults(site, saved) {
    return { ...defaults[site], ...saved };
  }

  window.VideoSpeedController = {
    defaults,

    async getSettings(site) {
      const key = storageKey(site);
      const values = await chrome.storage.sync.get(key);
      return withDefaults(site, values[key]);
    },

    async setSettings(site, settings) {
      await chrome.storage.sync.set({ [storageKey(site)]: settings });
    },

    onSettingsChanged(site, callback) {
      const key = storageKey(site);
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes[key]) {
          callback(withDefaults(site, changes[key].newValue));
        }
      });
    },
  };
})();
