(function () {
  const site = window.TVerSC;
  const controller = window.VideoSpeedController;
  site.DEFAULT_SETTINGS = controller.defaults.tver;
  site.featureRegistry.register(site.SpeedControlButton);

  controller.startSite('tver', {
    init(settings) {
      site.toolbarManager.init(settings);
      site.volumeControl.init(settings);
    },
    updateSettings(settings) {
      site.toolbarManager.updateSettings(settings);
      site.volumeControl.updateSettings(settings);
    },
  });
})();
