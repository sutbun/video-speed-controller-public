// 「ボタンを除くプレイヤー上でホイールを回転させると音量が変わる」機能の実装。
// TVer(Video.jsベース)向け。speedControl.js とは別に、トグルバーのボタンを
// 持たない「プレーヤー全体を対象にした」機能のため、FeatureButton は継承せず
// 独立したシングルトンオブジェクトとして実装している(toolbarManager.js と
// 同じ「IIFEでオブジェクトを返す」構成)。
//
// - ホイール上回転で音量アップ、下回転で音量ダウン
// - ホイールクリック(中クリック)でミュート/ミュート解除を切り替え
// - 変更中(開始〜変更が止まって1秒後まで)は、プレーヤー中央(X)・
//   プレーヤー全体の高さの3/10(Y)の位置に現在の音量をチップ表示する
// - チップの透明度は設定(volumeTooltipOpacity)に従い、オプション画面
//   から変更できる(見た目・UIは speedControl.js のチップに合わせている)
// - wheel/中クリックは priorityGuard.js が window のキャプチャフェーズで
//   拾い、onWheel()/onMiddleClick() を呼び出す(自前ボタン上の操作や、
//   他拡張機能・ページの既定動作より先に処理するため)
(function () {
  window.TVerSC = window.TVerSC || {};

  const HIDE_DELAY_MS = 1000; // 変更が止まってからチップを隠すまでの時間
  const CHIP_CLASS = 'tver-sc-volume-chip';
  const VISIBLE_CLASS = 'tver-sc-visible';

  window.TVerSC.volumeControl = (function () {
    const dom = window.TVerSC.tverDom;

    let settings = null;
    let chipEl = null;
    let hideTimer = null;

    function clamp01(value) {
      return Math.min(1, Math.max(0, value));
    }

    // チップの透明度は速度チップと同様、要素の子(CSS変数)経由で反映する。
    // .tver-sc-visible クラスのopacity値をCSS変数化しておくことで、
    // 「表示/非表示の切り替え(class)」と「設定による透明度の強さ(変数)」
    // を独立させ、インラインstyleでの直接opacity指定によるクラス上書きの
    // 競合を避けている。
    function applyOpacity(opacity) {
      if (!chipEl) return;
      chipEl.style.setProperty('--tver-sc-volume-opacity', opacity);
    }

    // チップが「現在のプレーヤー」の子要素として存在することを保証する。
    // TVerはSPAでプレーヤーのDOMが作り直されることがあるため、表示の
    // たびに接続状態を確認し、必要なら作り直す(toolbarManager.jsの
    // コンテナ再設置と同じ考え方)。
    function ensureChip() {
      const playerContainer = dom.getPlayerContainer();
      if (!playerContainer) return null;

      if (chipEl && chipEl.isConnected && chipEl.parentElement === playerContainer) {
        return chipEl;
      }

      if (chipEl && chipEl.remove) chipEl.remove();

      chipEl = document.createElement('div');
      chipEl.className = CHIP_CLASS;
      applyOpacity(settings ? settings.volumeTooltipOpacity : window.TVerSC.DEFAULT_SETTINGS.volumeTooltipOpacity);

      // 絶対配置(X:中央、Y:全体の高さの3/10)の基準にするため、プレーヤー
      // コンテナに position がなければ与える(toolbarManager.mountFloating
      // と同じ対策)。
      const computedPosition = getComputedStyle(playerContainer).position;
      if (computedPosition === 'static') {
        playerContainer.style.position = 'relative';
      }
      playerContainer.appendChild(chipEl);
      return chipEl;
    }

    function formatVolumeText(video) {
      if (video.muted) return 'ミュート';
      return `${Math.round(video.volume * 100)}`;
    }

    function showChip(video) {
      const chip = ensureChip();
      if (!chip) return;

      chip.textContent = formatVolumeText(video);
      chip.classList.add(VISIBLE_CLASS);

      // 変更が止まって1秒経過したら隠す。変更が続く間は都度延長する。
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        chip.classList.remove(VISIBLE_CLASS);
      }, HIDE_DELAY_MS);
    }

    // --- priorityGuard.js から呼ばれる優先処理ハンドラ ---

    function onWheel(e) {
      const video = dom.getVideo();
      if (!video) return;

      const wheelUp = e.deltaY < 0; // ホイールを上方向に回した
      const direction = wheelUp ? 1 : -1;
      const step = (settings && settings.volumeStep) || window.TVerSC.DEFAULT_SETTINGS.volumeStep;

      // ミュート中は実質音量0とみなして計算する。
      const current = video.muted ? 0 : video.volume;
      const next = clamp01(current + direction * step);

      // 音量を上げる操作をした場合は、ミュート中でも自動的に解除する
      // (そうしないと、ミュート中に音量を上げても音が出ないままになる)。
      if (video.muted && direction > 0) {
        video.muted = false;
      }
      video.volume = next;

      showChip(video);
    }

    function onMiddleClick() {
      const video = dom.getVideo();
      if (!video) return;

      video.muted = !video.muted;
      showChip(video);
    }

    // --- 設定の反映 ---

    function init(initialSettings) {
      settings = initialSettings;
      applyOpacity(settings.volumeTooltipOpacity);
    }

    function updateSettings(partialOrFullSettings) {
      settings = { ...settings, ...partialOrFullSettings };
      applyOpacity(settings.volumeTooltipOpacity);
    }

    return { init, updateSettings, onWheel, onMiddleClick };
  })();
})();
