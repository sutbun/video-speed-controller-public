// TVerの動画プレーヤーのDOM要素を取得するための小さなヘルパー群。
// YouTube版(youtubeDom.js)と同じ思想で、「参照をキャッシュせず毎回取得する」
// ことを前提にしている(TVerもSPAであり、動画切り替え・CM(広告)の再生などで
// プレーヤーのDOMが作り直される/入れ替わることがあるため)。
//
// 【重要な注意】
// TVerは「サイトの仕様変更」が比較的頻繁に起きるサイトで、動画プレーヤー周りの
// DOM構造(クラス名等)が変わることがある。本ファイルのセレクタは、
// 2025年頃の情報をもとにTVerがVideo.js(https://videojs.com/)ベースの
// プレーヤーを使っていることを前提に組んでいる:
//   - プレーヤー全体のコンテナ: <video-js aria-label="Video Player"> または
//     <div aria-label="Video Player"> (Video.jsの初期化のされ方による)
//   - Video.js標準の操作バー: .vjs-control-bar
//     (これはTVer独自ではなくVideo.jsライブラリ自体のクラス名なので、
//     TVer側のUI変更の影響を受けにくいと考えられる)
// もしボタンが表示されない/正しい位置に出ない場合は、実際のページで
// 開発者ツール(検証)を開き、動画プレーヤー要素のクラス名・aria-labelを
// 確認して、下記のセレクタ候補を調整してほしい。
(function () {
  window.TVerSC = window.TVerSC || {};

  const PLAYER_CONTAINER_SELECTORS = [
    'div[aria-label="Video Player"]',
    'video-js[aria-label="Video Player"]',
    '.video-js',
  ];

  window.TVerSC.tverDom = {
    // 再生中の <video> 要素
    getVideo() {
      const container = this.getPlayerContainer();
      if (container) {
        const video = container.querySelector('video');
        if (video) return video;
      }
      // コンテナが見つからない場合のフォールバック:
      // ページ内の<video>要素をそのまま探す(広告表示中は複数存在しうるため、
      // 再生時間を持つ=実際に読み込まれているものを優先する)。
      const all = Array.from(document.querySelectorAll('video'));
      return all.find((v) => v.readyState > 0) || all[0] || null;
    },

    // プレーヤー全体のコンテナ(ボタン設置・フォールバック表示の基準にする)
    getPlayerContainer() {
      // 【修正】前回、<video>の祖先で class に"player"を含む要素を探す
      // フォールバックを追加したが、これは下の3セレクタ(特に'.video-js'は
      // Video.jsが必ず付与する標準クラスのため、通常ほぼ確実にヒットする)が
      // すべて不一致だった場合にしか実行されない経路だった。実際には
      // '.video-js'がヒットしてそこで即returnしてしまうため、CM(広告)や
      // クリック用の透明レイヤーなどを含む、もっと外側の「プレーヤー全体」
      // ラッパー(TVerでは例えば"Episode_player__8Rz_P"のようなCSS
      // Modulesクラス名)まで範囲が広がらず、isOverPlayerOutsideButtons()の
      // contains()判定がそれらのレイヤー上では常に失敗していた(=音量ホイール
      // 操作・ホイールクリックのミュート切り替え・チップ表示が一切反応しない
      // 不具合の原因)。
      // そのため、まず基準となる要素を決めたうえで、その祖先を辿り、
      // class名に"player"を含む(大文字小文字無視)要素があれば、
      // 一番外側のものまで採用範囲を広げるようにする。
      let container = null;
      for (const selector of PLAYER_CONTAINER_SELECTORS) {
        const el = document.querySelector(selector);
        if (el) {
          container = el;
          break;
        }
      }
      if (!container) {
        const video = document.querySelector('video');
        if (video) {
          container = video.closest('[class*="player" i]') || video.closest('div');
        }
      }
      if (!container) return null;

      // body/htmlまで際限なく遡ると、ページ全体を「プレーヤー」とみなす
      // ような誤判定(例: <body class="xxx-player-page">)を招くため、
      // 遡る階層数に上限を設ける。
      const MAX_ANCESTOR_LEVELS = 6;
      let widest = container;
      let ancestor = container.parentElement;
      let level = 0;
      while (ancestor && ancestor !== document.body && ancestor !== document.documentElement && level < MAX_ANCESTOR_LEVELS) {
        const className = typeof ancestor.className === 'string' ? ancestor.className : (ancestor.getAttribute && ancestor.getAttribute('class')) || '';
        if (/player/i.test(className)) {
          widest = ancestor;
        }
        ancestor = ancestor.parentElement;
        level += 1;
      }
      return widest;
    },

    // 操作バー(再生ボタン・シークバー・音量・フルスクリーン等が並ぶ行)。
    // Video.js標準の`.vjs-control-bar`を最優先に探すが、TVer側がクラス名を
    // 独自化している/video.jsの上に自前のスキンを被せているケースに備えて
    // 候補を複数用意しておく。属性値の部分一致(大文字小文字無視)により、
    // 例えば `TVerControlBar-xxxxx` のようなハッシュ付きクラス名にも対応する。
    getControlBar() {
      const container = this.getPlayerContainer();
      if (!container) return null;

      const selectors = [
        '.vjs-control-bar',
        '[class*="vjs-control-bar" i]',
        '[class*="control-bar" i]',
        '[class*="controlbar" i]',
        '[class*="ControlBar" i]',
      ];
      for (const selector of selectors) {
        const el = container.querySelector(selector);
        if (el) return el;
      }
      return null;
    },

    // 操作バー内で、ボタンを挿入する基準にする要素
    // (フルスクリーンボタンの手前あたりに置きたいので、それを探す。
    //  見つからなければnullを返し、呼び出し側は操作バーの末尾に追加する)
    // Video.js標準クラスに加え、TVer独自クラス名の可能性を考慮した
    // 部分一致セレクタも候補に含める。
    getControlBarAnchor() {
      const controlBar = this.getControlBar();
      if (!controlBar) return null;

      const selectors = [
        '.vjs-fullscreen-control',
        '[class*="fullscreen" i]',
        '.vjs-volume-panel',
        '[class*="volume" i]',
        '[class*="settings" i]',
        '[class*="gear" i]',
      ];
      for (const selector of selectors) {
        const el = controlBar.querySelector(selector);
        if (el) return el;
      }
      return null;
    },
  };
})();
