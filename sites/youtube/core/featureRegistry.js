// 機能ボタン(FeatureButtonのサブクラス)を集めておくだけの単純なレジストリ。
// main.js で register() し、toolbarManager が getAll() で取り出してマウントする。
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  window.EnhancerYT.featureRegistry = (function () {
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
