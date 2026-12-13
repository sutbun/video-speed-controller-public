// 「ホイールで再生速度を段階的に変更するボタン」の実装。TVer(Video.jsベース)向け。
// - ボタン上でホイール回転 → ページはスクロールさせず、速度だけ変える
// - 現在の再生速度は、ボタンの左隣に「x1.50」形式のチップとして、ボタンが
//   表示されている間は常時表示する(ホバー時だけの一時表示ではない)
// - クリックでデフォルト速度に戻す
// - ホイール方向の反転は設定(reverseWheel)に従う
// - チップの透明度は設定(tooltipOpacity)に従い、オプション画面から変更できる
// - wheel/click は priorityGuard.js が window のキャプチャフェーズで
//   拾い、onWheel()/onClick() を呼び出す(他拡張機能より先に処理するため)
//
// YouTube版との違い:
// - ボタンに `ytp-button` クラスを付与していない(TVer/Video.js側にそのクラスは
//   存在しないため)。代わりにVideo.js標準の `vjs-control vjs-button` を付与し、
//   操作バー内の他ボタンと同じ扱い(サイズ・フォーカスリング等)に馴染ませつつ、
//   実際の見た目は `tver-sc-btn` 側の指定で上書きする。
// - YouTube本体のCSS(`.ytp-chrome-controls .ytp-button` の overflow:hidden)に
//   対する対策コメントは削除したが、ツールチップをボタンの子要素にしない構造
//   自体はVideo.js側でも同様の問題が起きうるため踏襲している。
(function () {
  window.TVerSC = window.TVerSC || {};

  const WATCHDOG_INTERVAL_MS = 150;
  const WATCHDOG_MAX_ATTEMPTS = 3;
  const SEEK_RESTORE_WINDOW_MS = 1000;

  // シンプルな速度計(スピードメーター)風アイコン。
  const SPEED_ICON_SVG = `
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none">
      <path d="M4 15.5a8 8 0 1 1 16 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M12 15.5l4.2-5.3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12" cy="15.5" r="1.6" fill="#fff"/>
    </svg>
  `;

  class SpeedControlButton extends window.TVerSC.FeatureButton {
    constructor(context) {
      super(context);
      this.tooltipEl = null;
      this.watchdogTimer = null;
      this.expectedSpeed = null; // 自分が最後に設定した速度(他拡張機能による上書き検知用)
      this.boundVideo = null;
      this.seekInProgress = false;
      this.seekRestoreUntil = 0;
      this.seekRestoresRemaining = 0;
      this.onRateChange = () => this.syncSeekSpeed();
      this.onSeek = (event) => {
        if (!this.isSeekRestoreActive()) {
          this.seekRestoresRemaining = WATCHDOG_MAX_ATTEMPTS;
        }
        this.seekInProgress = event.type === 'seeking';
        this.seekRestoreUntil = performance.now() + SEEK_RESTORE_WINDOW_MS;
        clearTimeout(this.watchdogTimer);
        this.syncSeekSpeed();
      };
      this.onPlay = () => {
        if (this.isSeekRestoreActive()) {
          this.syncSeekSpeed();
        } else if (this.expectedSpeed !== null) {
          this.armWatchdog();
        }
      };
      this.onEmptied = () => {
        this.seekInProgress = false;
        this.seekRestoreUntil = 0;
        clearTimeout(this.watchdogTimer);
      };
    }

    createElement() {
      const wrapper = document.createElement('div');
      wrapper.className = 'tver-sc-btn-wrap';

      const button = document.createElement('button');
      button.className = 'vjs-control vjs-button tver-sc-btn tver-sc-speed-btn';
      button.setAttribute('type', 'button');
      button.setAttribute('aria-label', '再生速度（ホイールで変更、クリックでリセット）');
      // title属性はOSネイティブのツールチップを出してしまい、自前のツールチップと
      // 二重表示になるため付与しない(アクセシビリティ用のaria-labelのみ残す)。
      button.innerHTML = SPEED_ICON_SVG;

      const tooltip = document.createElement('div');
      tooltip.className = 'tver-sc-tooltip';
      tooltip.textContent = `x${this.settings.defaultSpeed.toFixed(2)}`;

      // ツールチップは button の子にはしない(= button.appendChild しない)。
      // ボタンにoverflow: hiddenが指定される可能性(Video.js標準ボタンや
      // TVer側のCSS)に備え、ラッパー配下の兄弟要素にしておくことで
      // クリップされずに「ボタンの左隣」へはみ出す表示ができるようにする。
      wrapper.appendChild(button);
      wrapper.appendChild(tooltip);

      // wheel/click は priorityGuard.js が window のキャプチャフェーズで
      // 拾って onWheel()/onClick() を呼ぶため、ここでは addEventListener
      // しない(二重処理を避けるため)。
      this.el = button;
      this.wrapperEl = wrapper;
      this.tooltipEl = tooltip;

      // this.tooltipEl を設定した後で呼ぶ(先に呼ぶとapplyTooltipOpacity内の
      // ガード節でthis.tooltipElがまだnullのため何も反映されず、初回だけ
      // 透明度設定が空振りするバグがあったため、代入後に移動した)。
      this.applyTooltipOpacity(this.settings.tooltipOpacity);

      const video = this.getVideo();
      if (video) {
        this.boundVideo = video;
        video.addEventListener('ratechange', this.onRateChange);
        video.addEventListener('seeking', this.onSeek);
        video.addEventListener('seeked', this.onSeek);
        video.addEventListener('play', this.onPlay);
        video.addEventListener('emptied', this.onEmptied);
        this.updateTooltipText(video.playbackRate);
      }

      // toolbarManager はこの戻り値を操作バー(またはフローティングコンテナ)に
      // 直接設置するため、button 単体ではなくラッパーごと返す。
      return wrapper;
    }

    clamp(value) {
      const { minSpeed, maxSpeed } = this.settings;
      return Math.min(maxSpeed, Math.max(minSpeed, value));
    }

    round(value) {
      // 浮動小数点誤差(0.1+0.2=0.30000000004など)を避けるため小数2桁に丸める
      return Math.round(value * 100) / 100;
    }

    // --- priorityGuard.js から呼ばれる優先処理ハンドラ ---

    onWheel(e) {
      const video = this.getVideo();
      if (!video) return;

      const { wheelStep, reverseWheel } = this.settings;
      const wheelUp = e.deltaY < 0; // ホイールを上方向に回した
      let direction = wheelUp ? 1 : -1;
      if (reverseWheel) direction *= -1;

      const current = video.playbackRate || 1;
      const next = this.round(this.clamp(current + direction * wheelStep));

      this.applySpeed(next);
      this.updateTooltipText(next);
    }

    onClick() {
      const video = this.getVideo();
      if (!video) return;

      const defaultSpeed = this.settings.defaultSpeed;
      this.applySpeed(defaultSpeed);
      this.updateTooltipText(defaultSpeed);
    }

    // --- 速度の適用と「意図しない上書き」への対策 ---

    applySpeed(next) {
      const video = this.getVideo();
      if (!video) return;
      this.expectedSpeed = next;
      video.playbackRate = next;
      if (this.isSeekRestoreActive()) {
        this.seekRestoresRemaining = WATCHDOG_MAX_ATTEMPTS;
      } else {
        this.armWatchdog();
      }
    }

    isSeekRestoreActive() {
      return this.seekInProgress || performance.now() < this.seekRestoreUntil;
    }

    syncSeekSpeed() {
      const video = this.boundVideo;
      // シーク中と完了直後の上書きは ratechange で拾い、表示も復元後の速度に合わせる。
      if (this.expectedSpeed !== null && this.seekRestoresRemaining > 0 && this.isSeekRestoreActive()
          && Math.abs(video.playbackRate - this.expectedSpeed) > 0.001) {
        this.seekRestoresRemaining -= 1;
        video.playbackRate = this.expectedSpeed;
      }
      this.updateTooltipText(video.playbackRate);
    }

    // expectedSpeed(このボタンで最後に設定した速度)を基準に、直後の数百msだけ
    // 実際の再生速度を監視し、ズレていたら再適用する。
    // (無限にやり合うことを避けるため、試行回数に上限を設けている)
    armWatchdog(attempt = 0) {
      clearTimeout(this.watchdogTimer);
      if (attempt >= WATCHDOG_MAX_ATTEMPTS) return;

      this.watchdogTimer = setTimeout(() => {
        const video = this.getVideo();
        if (!video || this.expectedSpeed === null) return;
        if (Math.abs(video.playbackRate - this.expectedSpeed) > 0.001) {
          video.playbackRate = this.expectedSpeed;
          this.armWatchdog(attempt + 1);
        }
      }, WATCHDOG_INTERVAL_MS);
    }

    // --- チップ(ボタンの左隣に現在速度を「x1.50」形式で常時表示) ---
    // 表示/非表示そのものはボタン(コンテナ)の表示状態に委ねる
    // (style.css の .tver-sc-container.tver-sc-visible 参照)。
    // ここでは表示中の文字列と透明度の更新のみを担当する。

    updateTooltipText(speed) {
      if (!this.tooltipEl) return;
      this.tooltipEl.textContent = `x${speed.toFixed(2)}`;
    }

    // オプション画面の設定(tooltipOpacity)をチップに反映する
    applyTooltipOpacity(opacity) {
      if (!this.tooltipEl) return;
      this.tooltipEl.style.opacity = opacity;
    }

    // オプション画面での設定変更をリアルタイムに反映する
    onSettingsChanged(newSettings) {
      super.onSettingsChanged(newSettings);
      this.applyTooltipOpacity(newSettings.tooltipOpacity);
    }

    destroy() {
      clearTimeout(this.watchdogTimer);
      if (this.boundVideo) {
        this.boundVideo.removeEventListener('ratechange', this.onRateChange);
        this.boundVideo.removeEventListener('seeking', this.onSeek);
        this.boundVideo.removeEventListener('seeked', this.onSeek);
        this.boundVideo.removeEventListener('play', this.onPlay);
        this.boundVideo.removeEventListener('emptied', this.onEmptied);
      }
      // FeatureButton基底クラスのdestroy()はthis.el(= button)しか
      // 除去しないため、ラッパーごと取り除いておく。
      if (this.wrapperEl && this.wrapperEl.remove) {
        this.wrapperEl.remove();
      }
      this.wrapperEl = null;
      super.destroy();
    }
  }

  window.TVerSC.SpeedControlButton = SpeedControlButton;
})();
