// TVerのプレーヤーに、登録済みの機能ボタンをまとめて設置する。
//
// YouTube版との一番の違いはここ:
// YouTubeは「.ytp-right-controls」という安定した操作バーのクラス名が
// あったが、TVerは仕様変更が比較的頻繁で、操作バー内部の構造を前提にすると
// 壊れやすい。そのため2段構えにしている。
//   1. Video.js標準の操作バー(.vjs-control-bar)が見つかれば、そこに
//      他のボタンと横並びで設置する(YouTube版と同じ見た目の体験)
//   2. 見つからない場合は、プレーヤーコンテナの右上に浮かせて表示する
//      フォールバック(操作バー内部の構造に依存しないため、TVer側の
//      細かいUI変更の影響を受けにくい)
//
// TVerはSPAであり、動画切り替えやCM(広告)の挿入などでプレーヤーのDOMが
// 作り直される/入れ替わることがあるため、YouTube版同様MutationObserverで
// 監視し続け、必要なら再設置する。YouTube側にあった「yt-navigate-finish」
// のようなTVer専用のナビゲーション完了イベントは(把握している範囲では)
// 存在しないため、MutationObserver + 定期チェックのみで対応する。
(function () {
  window.TVerSC = window.TVerSC || {};

  const CONTAINER_ID = 'tver-sc-container';
  const VISIBLE_CLASS = 'tver-sc-visible';

  window.TVerSC.toolbarManager = (function () {
    const dom = window.TVerSC.tverDom;

    let settings = null;
    let instances = [];
    let observer = null;
    let mountScheduled = false;
    let hideTimer = null;
    let globalListenerAttached = false;
    let lastMouseX = null;
    let lastMouseY = null;

    function teardown() {
      const existing = document.getElementById(CONTAINER_ID);
      if (existing) existing.remove();
      instances.forEach((instance) => instance.destroy && instance.destroy());
      instances = [];
    }

    function isPointInRect(x, y, rect) {
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }

    // カーソルが静止している間は、最後に記録した座標でボタン上かを判定する。
    function scheduleHide(container) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        const rect = container.getBoundingClientRect();
        if (lastMouseX !== null && isPointInRect(lastMouseX, lastMouseY, rect)) {
          scheduleHide(container);
          return;
        }
        container.classList.remove(VISIBLE_CLASS);
      }, settings.autoHideSeconds * 1000);
    }

    // ボタン群を「カーソルが動画上にあるときだけ」表示する制御。
    //
    // プレーヤー要素やボタンコンテナに直接イベントリスナーを付けるのではなく、
    // document全体のmousemoveを1つだけ監視し、毎回そのときの座標が
    // 「今現在の」プレーヤーコンテナの矩形内にあるかどうかをその場で判定する。
    // TVerはCM挿入や動画切り替えでプレーヤー配下のDOMを頻繁に作り直すため、
    // 特定の要素インスタンスにリスナーを貼る方式だと、作り直された瞬間に
    // 参照が古くなり判定が効かなくなる恐れがある。座標判定を都度やり直す
    // ことで、その時点のプレーヤー・ボタンコンテナを毎回取得し直し、
    // 参照の古さに影響されないようにしている。
    //
    // - 座標がプレーヤーコンテナ内 → 表示し、非表示タイマーを再設定
    // - 設定時間内にカーソルが動かなければ、ボタン自身の上にある場合を除いて非表示
    // - 座標がプレーヤーコンテナ外 → 即座に非表示
    function handleGlobalMouseMove(event) {
      lastMouseX = event.clientX;
      lastMouseY = event.clientY;

      const container = document.getElementById(CONTAINER_ID);
      if (!container) return;

      const playerContainer = dom.getPlayerContainer();
      if (!playerContainer) {
        clearTimeout(hideTimer);
        container.classList.remove(VISIBLE_CLASS);
        return;
      }

      const rect = playerContainer.getBoundingClientRect();
      const inside = isPointInRect(event.clientX, event.clientY, rect);

      if (inside) {
        container.classList.add(VISIBLE_CLASS);
        scheduleHide(container);
      } else {
        clearTimeout(hideTimer);
        container.classList.remove(VISIBLE_CLASS);
      }
    }

    function ensureGlobalListener() {
      if (globalListenerAttached) return;
      globalListenerAttached = true;
      document.addEventListener('mousemove', handleGlobalMouseMove, true);
    }

    function buildInstances(context) {
      return window.TVerSC.featureRegistry.getAll().map((FeatureButtonClass) => {
        const instance = new FeatureButtonClass(context);
        return instance;
      });
    }

    function mountIntoControlBar(controlBar, context) {
      const container = document.createElement('div');
      container.id = CONTAINER_ID;
      // 'tver-sc-in-bar': 操作バーの一員として設置された状態であることを
      // CSS側に伝えるためのクラス。フローティング設置時(tver-sc-floating)と
      // 見た目のルールを分けるために使う。
      container.className = 'tver-sc-container tver-sc-in-bar';

      instances = buildInstances(context);
      instances.forEach((instance) => {
        const el = instance.createElement();
        container.appendChild(el);
      });

      const anchor = dom.getControlBarAnchor();
      if (anchor && anchor.parentElement === controlBar) {
        controlBar.insertBefore(container, anchor);
      } else {
        controlBar.appendChild(container);
      }
    }

    function mountFloating(playerContainer, context) {
      const container = document.createElement('div');
      container.id = CONTAINER_ID;
      container.className = 'tver-sc-container tver-sc-floating';

      instances = buildInstances(context);
      instances.forEach((instance) => {
        const el = instance.createElement();
        container.appendChild(el);
      });

      // 絶対配置の基準にするため、プレーヤーコンテナに position がなければ与える。
      // (Video.jsのコンテナは通常position: relativeだが、フォールバック経路
      //  = 想定外の構造の可能性があるため念のため保証する)
      const computedPosition = getComputedStyle(playerContainer).position;
      if (computedPosition === 'static') {
        playerContainer.style.position = 'relative';
      }
      playerContainer.appendChild(container);
    }

    function tryMount() {
      const video = dom.getVideo();
      if (!video) return;

      const existing = document.getElementById(CONTAINER_ID);
      if (existing && existing.isConnected) return; // 既に設置済み
      if (existing) teardown(); // DOM上から消えていた場合は作り直す

      const context = {
        getVideo: () => dom.getVideo(),
        container: dom.getPlayerContainer(),
        settings,
      };

      const controlBar = dom.getControlBar();
      if (controlBar) {
        mountIntoControlBar(controlBar, context);
        return;
      }

      const playerContainer = dom.getPlayerContainer();
      if (playerContainer) {
        mountFloating(playerContainer, context);
      }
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

      // MutationObserverだけでは拾いにくい変化(属性のみの変更等)に備えた保険。
      setInterval(() => scheduleMountCheck(), 1500);
    }

    function init(initialSettings) {
      settings = initialSettings;

      // document.bodyの有無に関わらず貼れるので先に済ませておく。
      ensureGlobalListener();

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
      const previousAutoHideSeconds = settings.autoHideSeconds;
      settings = { ...settings, ...partialOrFullSettings };
      if (settings.autoHideSeconds !== previousAutoHideSeconds) {
        const container = document.getElementById(CONTAINER_ID);
        if (container?.classList.contains(VISIBLE_CLASS)) scheduleHide(container);
      }
      instances.forEach((instance) => {
        instance.onSettingsChanged && instance.onSettingsChanged(settings);
      });
    }

    return { init, updateSettings, getInstances: () => instances };
  })();
})();
