// YouTubeの操作バー(.ytp-right-controls)に、登録済みの機能ボタンをまとめて設置する。
// YouTubeはSPAなので、動画遷移でプレーヤーのDOMが作り直されることがある。
// そのためMutationObserverと yt-navigate-finish イベントの両方で再設置を試みる。
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  const CONTAINER_ID = 'enhancer-yt-container';

  window.EnhancerYT.toolbarManager = (function () {
    const dom = window.EnhancerYT.youtubeDom;

    let settings = null;
    let instances = [];
    let observer = null;
    let mountScheduled = false;

    function teardown() {
      const existing = document.getElementById(CONTAINER_ID);
      if (existing) existing.remove();
      instances.forEach((instance) => instance.destroy && instance.destroy());
      instances = [];
    }

    function tryMount() {
      const rightControls = dom.getRightControls();
      const video = dom.getVideo();
      if (!rightControls || !video) return;
      if (document.getElementById(CONTAINER_ID)) return; // 既に設置済み

      const container = document.createElement('div');
      container.id = CONTAINER_ID;
      container.className = 'enhancer-yt-container';

      const context = {
        getVideo: () => dom.getVideo(),
        player: dom.getPlayer(),
        settings,
      };

      instances = window.EnhancerYT.featureRegistry.getAll().map((FeatureButtonClass) => {
        const instance = new FeatureButtonClass(context);
        const el = instance.createElement();
        container.appendChild(el);
        return instance;
      });

      // 設定歯車などが並ぶ右側コントロールの先頭に挿入する
      rightControls.insertBefore(container, rightControls.firstChild);
    }

    function scheduleMountCheck() {
      if (mountScheduled) return;
      mountScheduled = true;
      setTimeout(() => {
        mountScheduled = false;
        tryMount();
      }, 200);
    }

    function startObserving() {
      tryMount();

      observer = new MutationObserver(() => scheduleMountCheck());
      observer.observe(document.body, { childList: true, subtree: true });

      // YouTubeのSPAナビゲーション完了イベント
      document.addEventListener('yt-navigate-finish', () => {
        teardown();
        scheduleMountCheck();
      });
    }

    function init(initialSettings) {
      settings = initialSettings;

      // 他拡張機能より先にイベントを捕まえるため content_scripts は
      // run_at: document_start で読み込んでいる。その時点では
      // document.body がまだ存在しない場合があるので待つ。
      if (document.body) {
        startObserving();
      } else {
        document.addEventListener('DOMContentLoaded', startObserving, { once: true });
      }
    }

    function updateSettings(partialOrFullSettings) {
      settings = { ...settings, ...partialOrFullSettings };
      instances.forEach((instance) => {
        instance.onSettingsChanged && instance.onSettingsChanged(settings);
      });
    }

    return { init, updateSettings, getInstances: () => instances };
  })();
})();
