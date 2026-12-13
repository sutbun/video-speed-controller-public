(function () {
  const site = window.EnhancerYT;
  site.featureRegistry.register(site.SpeedControlButton);

  window.VideoSpeedController.startSite('youtube', {
    init: site.toolbarManager.init,
    updateSettings: site.toolbarManager.updateSettings,
  });
})();
