// すべての「機能ボタン」が継承する基底クラス。
// 新しいボタン(ループ再生、スクリーンショット等)を追加するときは、
// このクラスを継承して createElement() を実装し、featureRegistry に登録するだけでよい。
//
// context には以下が渡される:
//   getVideo  : () => HTMLVideoElement | null  … 常に最新の<video>要素を取得する関数
//   player    : #movie_player 要素(取得時点のスナップショット)
//   settings  : 現在の設定オブジェクト
//
// ホイール/クリック/ホバーを「他の拡張機能より先に」処理したい場合は、
// サブクラスで onWheel(e) / onClick(e) / onMouseEnter(e) / onMouseLeave(e)
// を実装する。これらは自前で addEventListener するのではなく、
// priorityGuard.js が window のキャプチャフェーズで拾って呼び出す
// (詳細はpriorityGuard.jsを参照)。
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  window.EnhancerYT.FeatureButton = class FeatureButton {
    constructor(context) {
      this.context = context;
      this.el = null;
    }

    // 現在の設定を取得するショートカット
    get settings() {
      return this.context.settings;
    }

    // 現在の<video>要素を取得するショートカット
    getVideo() {
      return this.context.getVideo();
    }

    // ボタンのDOM要素を作って返す。サブクラスで必ず実装する。
    createElement() {
      throw new Error('FeatureButton: createElement() を実装してください');
    }

    // オプション画面で設定が変更されたときに呼ばれる
    onSettingsChanged(newSettings) {
      this.context.settings = newSettings;
    }

    // SPA遷移などでボタンを破棄するときに呼ばれる
    destroy() {
      if (this.el && this.el.remove) {
        this.el.remove();
      }
      this.el = null;
    }
  };
})();
