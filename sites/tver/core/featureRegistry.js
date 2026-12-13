// 機能ボタン(FeatureButtonのサブクラス)を集めておくだけの単純なレジストリ。
// main.js で register() し、toolbarManager が getAll() で取り出してマウントする。
(function () {
  window.TVerSC = window.TVerSC || {};

  window.TVerSC.featureRegistry = (function () {
    const registered = [];

    function register(FeatureButtonClass) {
      registered.push(FeatureButtonClass);
    }

    function getAll() {
      return registered.slice();
    }

    return { register, getAll };
  })();
})();
