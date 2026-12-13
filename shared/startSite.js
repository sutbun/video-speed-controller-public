(function () {
  const controller = window.VideoSpeedController;

  controller.startSite = async function (site, { init, updateSettings }) {
    let initialized = false;
    let settingsDuringStartup;
    controller.onSettingsChanged(site, (settings) => {
      if (initialized) {
        updateSettings(settings);
      } else {
        settingsDuringStartup = settings;
      }
    });

    let settings;
    try {
      settings = await controller.getSettings(site);
    } catch (error) {
      console.warn('設定を読み込めなかったため、既定値を使います。', error);
      settings = controller.defaults[site];
    }
    init(settingsDuringStartup ?? settings);
    initialized = true;
  };
})();
