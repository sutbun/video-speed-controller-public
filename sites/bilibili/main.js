(function () {
  const controller = window.VideoSpeedController;
  const site = controller.createOverlaySite({
    site: 'bilibili',
    videoSelectors: [
      '#bilibili-player video',
      '.bpx-player-container video',
      '.bilibili-player video',
      'video',
    ],
  });

  controller.startSite('bilibili', {
    init: site.init,
    updateSettings: site.updateSettings,
  });
})();
