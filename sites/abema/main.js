(function () {
  const controller = window.VideoSpeedController;
  const site = controller.createOverlaySite({
    site: 'abema',
    videoSelectors: [
      '.com-a-Player video',
      '.com-vod-VODPlayer video',
      '.com-live-LivePlayer video',
      'video',
    ],
  });

  controller.startSite('abema', {
    init: site.init,
    updateSettings: site.updateSettings,
  });
})();
