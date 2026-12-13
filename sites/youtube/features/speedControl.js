// 「ホイールで再生速度を段階的に変更するボタン」の実装。
// - ボタン上でホイール回転 → ページはスクロールさせず、速度だけ変える
// - 変更中・ホバー中はボタンの外側上部にツールチップで現在の速度を表示
// - クリックでデフォルト速度に戻す
// - ホイール方向の反転は設定(reverseWheel)に従う
// - wheel/click/ホバー は priorityGuard.js が window のキャプチャフェーズで
//   拾い、onWheel()/onClick()/onMouseEnter()/onMouseLeave() を呼び出す
//   (他拡張機能より先に処理するため)
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  const TOOLTIP_HIDE_DELAY_MS = 1200;
  const WATCHDOG_INTERVAL_MS = 150;
  const WATCHDOG_MAX_ATTEMPTS = 3;

  // YouTubeの他のアイコンに馴染むよう、シンプルな速度計(スピードメーター)風アイコン。
  // ミニマルさを優先し、装飾的な目盛り線は入れず、弧・針・中心点のみで構成。
  const SPEED_ICON_SVG = `
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none">
      <path d="M4 15.5a8 8 0 1 1 16 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M12 15.5l4.2-5.3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12" cy="15.5" r="1.6" fill="#fff"/>
    </svg>
  `;

  class SpeedControlButton extends window.EnhancerYT.FeatureButton {
    constructor(context) {
      super(context);
      this.tooltipEl = null;
      this.hideTimer = null;
      this.watchdogTimer = null;
      this.isHovering = false;
      this.expectedSpeed = null; // 自分が最後に設定した速度(他拡張機能による上書き検知用)
      this.boundVideo = null;
      this.onRateChange = null;
      this.onSeekRestore = null;
    }

    createElement() {
      const wrapper = document.createElement('div');
      wrapper.className = 'enhancer-yt-btn-wrap';

      const button = document.createElement('button');
      button.className = 'ytp-button enhancer-yt-btn enhancer-yt-speed-btn';
      button.setAttribute('aria-label', '再生速度（ホイールで変更、クリックでリセット）');
      // title属性はOSネイティブのツールチップを出してしまい、自前のツールチップと
      // 二重表示になるため付与しない(アクセシビリティ用のaria-labelのみ残す)。
      button.innerHTML = SPEED_ICON_SVG;

      const tooltip = document.createElement('div');
      tooltip.className = 'enhancer-yt-tooltip';
      tooltip.textContent = `${this.settings.defaultSpeed.toFixed(2)}x`;

      // ツールチップは button の子にはしない(= button.appendChild しない)。
      // YouTube本体のCSSが .ytp-chrome-controls .ytp-button に対して
      // overflow: hidden を指定しており、このボタンにも .ytp-button
      // クラスを付与しているため、子要素にすると「ボタンの外側上部」に
      // はみ出す表示が常にクリップされ、ホバーしても一切見えなくなって
      // しまう(実際に報告された不具合の原因)。ラッパー配下の兄弟要素と
      // することで overflow: hidden の影響を受けないようにしている。
      wrapper.appendChild(button);
      wrapper.appendChild(tooltip);

      // wheel/click/ホバーはすべて priorityGuard.js が window のキャプチャ
      // フェーズで拾って onWheel()/onClick()/onMouseEnter()/onMouseLeave()
      // を呼ぶため、ここでは addEventListener しない(二重処理を避けるため)。
      // priorityGuard.js は instance.el(= button そのもの)を基準に
      // イベント対象を判定するため、this.el は従来通りbuttonを指す。
      this.el = button;
      this.wrapperEl = wrapper;
      this.tooltipEl = tooltip;

      // ratechangeは「誰が再生速度を変えたか」に関わらずブラウザが必ず発火する
      // ネイティブイベントで、他拡張機能に横取りされる余地がない。
      // これを購読して常に表示内容を最新化しておくことで、たとえ
      // onMouseEnter/onMouseLeave が他拡張機能との競合で発火しなくても
      // (表示自体はCSSの:hoverが担う。style.css参照)、表示される数値は
      // 常に正しい状態に保たれる。
      const video = this.getVideo();
      if (video) {
        this.boundVideo = video;
        this.onRateChange = () => this.updateTooltipText(video.playbackRate);
        video.addEventListener('ratechange', this.onRateChange);
        this.updateTooltipText(video.playbackRate); // 初期表示も実際の値に合わせる

        // シークバーで再生位置を変更したり、一時停止から再生を再開したりすると、
        // YouTube本体が内部で記憶している再生速度(既定では1倍)をvideo要素に
        // 再適用し、この拡張機能で設定した速度が1倍に戻ってしまうことがある。
        // シーク開始(seeking)・完了(seeked)・再生再開(play)のタイミングで、
        // 他拡張機能対策として既に用意されているwatchdog(armWatchdog)を
        // 再起動し、直後に速度がズレていれば expectedSpeed(=最後にこの
        // ボタンで設定した速度)へ復元する。
        // expectedSpeedがnull(=このボタンでまだ一度も速度変更していない)の
        // 場合は何もしない(=既定速度のままで良いため)。
        this.onSeekRestore = () => {
          if (this.expectedSpeed !== null) this.armWatchdog();
        };
        video.addEventListener('seeking', this.onSeekRestore);
        video.addEventListener('seeked', this.onSeekRestore);
        // 一時停止 → 再開(play)でも同じ上書きが発生するため同じハンドラを流用する
        video.addEventListener('play', this.onSeekRestore);
      }

      // toolbarManager はこの戻り値を操作バーに直接設置するため、
      // button 単体ではなくラッパーごと返す。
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
      this.showTooltip(next);
    }

    onClick() {
      const video = this.getVideo();
      if (!video) return;

      const defaultSpeed = this.settings.defaultSpeed;
      this.applySpeed(defaultSpeed);
      this.showTooltip(defaultSpeed);
    }

    onMouseEnter() {
      this.handleHoverStart();
    }

    onMouseLeave() {
      this.handleHoverEnd();
    }

    // --- 速度の適用と「意図しない上書き」への対策 ---
    // 上書きの発生源は主に2つ:
    //   1. 一部の拡張機能(例: Enhancer for YouTubeの速度自動復元機能)が、
    //      他から変更された再生速度を自分の記憶している値に書き戻す
    //   2. シークバーで再生位置を変更した際、YouTube本体が内部で記憶している
    //      速度(既定では1倍)をvideo要素に再適用する(onSeekRestore参照)
    // どちらも「直後の数百msだけ値を監視し、ズレていたら再適用する」という
    // 同じwatchdog機構で対応する。

    applySpeed(next) {
      const video = this.getVideo();
      if (!video) return;
      this.expectedSpeed = next;
      video.playbackRate = next;
      this.armWatchdog();
    }

    // expectedSpeed(このボタンで最後に設定した速度)を基準に、直後の数百msだけ
    // 実際の再生速度を監視し、ズレていたら再適用する。
    // (無限にやり合うことを避けるため、試行回数に上限を設けている)
    // 呼び出し元: applySpeed() (自分で速度を変えた直後)、
    //             onSeekRestore (シークで速度がリセットされた場合に備えて)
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

    // --- ツールチップ(ボタンの外側上部に現在速度を表示) ---

    handleHoverStart() {
      this.isHovering = true;
      clearTimeout(this.hideTimer);
      const video = this.getVideo();
      const speed = video ? video.playbackRate : this.settings.defaultSpeed;
      this.renderTooltip(speed);
    }

    handleHoverEnd() {
      this.isHovering = false;
      this.scheduleHide();
    }

    updateTooltipText(speed) {
      if (!this.tooltipEl) return;
      this.tooltipEl.textContent = `${speed.toFixed(2)}x`;
    }

    // JS側から明示的に「見せる」ときに使う(is-visibleを付与)。
    // 実際にホバー中かどうかの見た目上の表示はCSSの:hoverが独立して
    // 担っているため、ここでのis-visible付与はホイール/クリック直後の
    // 一時表示、および onMouseEnter が発火できた場合の即時表示のためのもの。
    renderTooltip(speed) {
      this.updateTooltipText(speed);
      if (this.tooltipEl) this.tooltipEl.classList.add('is-visible');
    }

    scheduleHide() {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        if (this.isHovering) return; // ホバー中は消さない
        if (this.tooltipEl) this.tooltipEl.classList.remove('is-visible');
      }, TOOLTIP_HIDE_DELAY_MS);
    }

    // 変更時(ホイール/クリック)の表示: 反映してから自動的に隠すタイマーを張る
    showTooltip(speed) {
      this.renderTooltip(speed);
      this.scheduleHide();
    }

    destroy() {
      clearTimeout(this.hideTimer);
      clearTimeout(this.watchdogTimer);
      if (this.boundVideo && this.onRateChange) {
        this.boundVideo.removeEventListener('ratechange', this.onRateChange);
      }
      if (this.boundVideo && this.onSeekRestore) {
        this.boundVideo.removeEventListener('seeking', this.onSeekRestore);
        this.boundVideo.removeEventListener('seeked', this.onSeekRestore);
        this.boundVideo.removeEventListener('play', this.onSeekRestore);
      }
      // FeatureButton基底クラスのdestroy()はthis.el(= button)しか
      // 除去しないため、ラッパーごと取り除いておく(通常はtoolbarManager側で
      // コンテナごと消えるため必須ではないが、念のため)。
      if (this.wrapperEl && this.wrapperEl.remove) {
        this.wrapperEl.remove();
      }
      this.wrapperEl = null;
      super.destroy();
    }
  }

  window.EnhancerYT.SpeedControlButton = SpeedControlButton;
})();
