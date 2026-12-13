// YouTubeプレーヤーのDOM要素を取得するための小さなヘルパー群。
// 動画/コントロールバーはSPA遷移のたびに差し替わることがあるため、
// 「参照をキャッシュせず毎回取得する」ことを前提に作っている。
(function () {
  window.EnhancerYT = window.EnhancerYT || {};

  window.EnhancerYT.youtubeDom = {
    // 再生中の <video> 要素
    getVideo() {
      return (
        document.querySelector('.html5-video-player video.html5-main-video') ||
        document.querySelector('video.html5-main-video')
      );
    },

    // プレーヤー本体（#movie_player）
    getPlayer() {
      return document.querySelector('#movie_player');
    },

    // 右側の操作ボタン群（設定歯車・字幕・全画面などが並ぶ場所）
    getRightControls() {
      return document.querySelector('.ytp-right-controls');
    },

    // 操作バー全体
    getChromeBottom() {
      return document.querySelector('.ytp-chrome-bottom');
    },
  };
})();
