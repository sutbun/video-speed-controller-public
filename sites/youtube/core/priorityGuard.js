// 「自分のボタンの上で起きたホイール/クリックは、他の拡張機能(例: Enhancer for
// YouTube)より先にこの拡張機能が処理する」ためのガード。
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
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  const BUTTON_SELECTOR = '.enhancer-yt-btn';

  // wheel/click用: 子要素(SVGアイコンなど)上で起きても、祖先を遡ってボタンに
  // 割り当てる。これらのイベントはbubbleするため、closest()で問題ない。
  function findButtonElement(target) {
    if (!(target instanceof Element)) return null;
    return target.closest(BUTTON_SELECTOR);
  }

  // mouseenter/mouseleave用: この2つはbubbleしないため、closest()で祖先まで
  // 遡って判定すると、ボタン内の子要素間(例: SVGアイコン⇔ボタン自身のpadding
  // 部分)でカーソルが動いただけの遷移まで拾ってしまい、まだボタンの外に
  // 出ていないのにonMouseLeaveが誤発火する等の不具合になる。
  // そのため、実際にe.targetがボタン要素そのものであるイベントだけを対象にする
  // (= 従来ボタンに直接addEventListenerしていたときと同じ挙動)。
  function findExactButtonElement(target) {
    return target instanceof Element && target.matches(BUTTON_SELECTOR) ? target : null;
  }

  function findInstance(buttonEl) {
    const toolbarManager = window.EnhancerYT.toolbarManager;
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
    (e) => dispatch('onWheel', e, findButtonElement(e.target)),
    { capture: true, passive: false }
  );

  window.addEventListener(
    'click',
    (e) => dispatch('onClick', e, findButtonElement(e.target)),
    { capture: true }
  );

  // ホイール/クリックと同じ理由(他拡張機能がグローバルにマウスイベントを
  // 先取りしている可能性)でホバーも潰される可能性があるため、同じ優先
  // ガードに統一しておく。ただし実測の結果、環境によってはこの経路自体が
  // 他拡張機能に完全に先取りされ、一度もこちらに届かないケースがあることを
  // 確認済み(document_startで先に登録しても、他拡張機能がcontent script
  // ではなくページのメインワールドにスクリプトを注入している場合、registration
  // orderの前提が効かない)。そのため表示/非表示の主たる制御はCSSの:hover
  // (speedControl.js側のstyle.css参照、JSに一切依存しない)に譲り、ここでの
  // onMouseEnter/onMouseLeaveはあくまで「効けば早く反応できる」保険として
  // 残している。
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
