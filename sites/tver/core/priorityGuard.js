// 「自分のボタンの上で起きたホイール/クリックは、他の拡張機能より先に
// この拡張機能が処理する」ためのガード。YouTube版と全く同じ仕組み。
//
// 仕組み:
//   - window に capture: true で登録する = イベントが実際のボタンに届く前の
//     「最も外側」の段階で拾える。
//   - manifest.json でこのファイルを含む content script を run_at:
//     "document_start" で読み込むことで、他の拡張機能(多くはdocument_idle
//     以降にリスナーを登録する)より先に登録できる可能性を最大化する。
//   - 対象が自分のボタンだと分かったら preventDefault() +
//     stopImmediatePropagation() し、以降の(他拡張機能を含む)リスナーには
//     一切イベントを渡さない。
//
// 注意: これはブラウザの仕様上「必ず自分が一番」であることを保証する機能では
// ない(他の拡張機能も document_start かつ同時に window で capture
// 登録していた場合、登録順は不定)。ただし実務上ほとんどのケースをカバーする、
// 最も効果的な対策。
//
// 各機能ボタン(FeatureButton)は、優先的に処理したいイベントに対応する
// onWheel(e) / onClick(e) / onMouseEnter(e) / onMouseLeave(e) メソッドを
// 実装するだけでよい。実装しなければ素通りする(=このボタンでは何もしない)。
//
// 上記に加えて、ボタンではなく「プレーヤー全体(操作バーを除く)」を対象に
// した操作(volumeControl.js の音量ホイール操作・ミュートの中クリック)も
// ここで拾う。対象が自前ボタン、または操作バー(シークバー・音量・
// 再生/一時停止ボタン等が並ぶ行)の中の場合は何もしない。
//
// 【修正履歴】以前は target.closest('button, [role="button"]') で
// 「いずれかのボタン要素の上か」を判定していたが、TVerの動画には
// 再生/一時停止を切り替えるための透明な全面クリックレイヤーが
// button要素(またはrole="button")として実装されており、これに
// 引っかかってプレーヤーのほぼ全域が「ボタンの上」と誤判定され、
// ホイール操作が常に素通り(preventDefaultされずページがスクロール)
// していた。実際に除外したいのは「操作バーの中かどうか」であるため、
// 判定を操作バー(dom.getControlBar())の内外に変更する。
(function () {
  window.TVerSC = window.TVerSC || {};

  const BUTTON_SELECTOR = '.tver-sc-btn';

  // wheel/click用: 子要素(SVGアイコンなど)上で起きても、祖先を遡ってボタンに
  // 割り当てる。これらのイベントはbubbleするため、closest()で問題ない。
  function findButtonElement(target) {
    if (!(target instanceof Element)) return null;
    return target.closest(BUTTON_SELECTOR);
  }

  // mouseenter/mouseleave用: この2つはbubbleしないため、closest()で祖先まで
  // 遡って判定すると、ボタン内の子要素間でカーソルが動いただけの遷移まで
  // 拾ってしまい、まだボタンの外に出ていないのにonMouseLeaveが誤発火する
  // 等の不具合になる。そのため、実際にe.targetがボタン要素そのものである
  // イベントだけを対象にする。
  function findExactButtonElement(target) {
    return target instanceof Element && target.matches(BUTTON_SELECTOR) ? target : null;
  }

  // volumeControl.js向け: 自前ボタン(.tver-sc-btn)の上かどうかの判定。
  // findButtonElement()と同じロジックだが、真偽値だけが欲しいのでこちらを
  // 用意する。
  function isOnOwnButton(target) {
    return !!findButtonElement(target);
  }

  // volumeControl.js向け: 「操作バー(コントロールバー)の中」判定に使う。
  // TVer/Video.js標準の再生・シークバー・音量等のボタンはすべて操作バー
  // (dom.getControlBar())の中にまとまっているため、個々のボタン要素を
  // 洗い出すのではなく、操作バーへの包含関係で一括して除外する。
  function isOverControlBar(target) {
    if (!(target instanceof Node)) return false;
    const dom = window.TVerSC.tverDom;
    const controlBar = dom && dom.getControlBar();
    return !!(controlBar && controlBar.contains(target));
  }

  // wheel/mousedown/auxclickの対象が「自前ボタン・操作バーを除く、
  // 現在のプレーヤー領域内」かどうかを判定する。
  function isOverPlayerOutsideButtons(target) {
    if (isOnOwnButton(target) || isOverControlBar(target)) return false;
    const dom = window.TVerSC.tverDom;
    const playerContainer = dom && dom.getPlayerContainer();
    if (!playerContainer) return false;
    return target instanceof Node && playerContainer.contains(target);
  }

  function findInstance(buttonEl) {
    const toolbarManager = window.TVerSC.toolbarManager;
    if (!toolbarManager) return null;
    return toolbarManager.getInstances().find((instance) => instance.el === buttonEl);
  }

  function dispatch(handlerName, e, buttonEl) {
    if (!buttonEl) return; // 自分のボタン以外は素通りする

    const instance = findInstance(buttonEl);
    if (!instance || typeof instance[handlerName] !== 'function') return;

    e.preventDefault();
    e.stopImmediatePropagation();
    instance[handlerName](e);
  }

  window.addEventListener(
    'wheel',
    (e) => {
      const ownButtonEl = findButtonElement(e.target);
      if (ownButtonEl) {
        dispatch('onWheel', e, ownButtonEl);
        return;
      }

      // 自前ボタン上でなければ、「ボタンを除くプレイヤー上」の音量操作
      // (volumeControl.js)を試す。
      const volumeControl = window.TVerSC.volumeControl;
      if (!volumeControl || !isOverPlayerOutsideButtons(e.target)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      volumeControl.onWheel(e);
    },
    { capture: true, passive: false }
  );

  window.addEventListener(
    'click',
    (e) => dispatch('onClick', e, findButtonElement(e.target)),
    { capture: true }
  );

  // ホイールクリック(中クリック)でのミュート切り替え(volumeControl.js)。
  // mousedownの時点でpreventDefaultしないと、Chromeの中クリックドラッグに
  // よる自動スクロール(オートスクロールカーソル)が先に始まってしまうため、
  // click/auxclickではなくmousedownで処理する。
  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button !== 1) return; // 中クリックのみ対象

      const volumeControl = window.TVerSC.volumeControl;
      if (!volumeControl || !isOverPlayerOutsideButtons(e.target)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      volumeControl.onMiddleClick(e);
    },
    { capture: true }
  );

  // mousedown側で処理済みのため、後続のauxclickでは中クリック特有の
  // 既定動作だけを念のため打ち消す(ミュート切り替えは再実行しない)。
  window.addEventListener(
    'auxclick',
    (e) => {
      if (e.button !== 1) return;
      if (!isOverPlayerOutsideButtons(e.target)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true }
  );

  // onMouseEnter/onMouseLeaveは、それらを実装したい将来の機能ボタン向けの
  // 汎用フックとして残している。現状のspeedControlButtonは実装しておらず
  // (dispatch側でハンドラ未実装なら素通りする)、何も起きない。
  window.addEventListener(
    'mouseenter',
    (e) => dispatch('onMouseEnter', e, findExactButtonElement(e.target)),
    { capture: true }
  );

  window.addEventListener(
    'mouseleave',
    (e) => dispatch('onMouseLeave', e, findExactButtonElement(e.target)),
    { capture: true }
  );
})();
