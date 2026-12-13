(function () {
  const RECOVERY_WINDOW_MS = 1000;
  const EPISODE_RECOVERY_WINDOW_MS = 5000;
  const MAX_RECOVERIES = 3;
  const EPISODE_RATE_KEY = 'netflix-sc:episode-rate';
  const VOLUME_DISPLAY_MS = 1000;
  const PLAYER_CONTROL_SELECTOR = [
    'button', 'input', 'a', 'select', 'textarea', '[contenteditable]',
    '[role="button"]', '[role="slider"]', '[role="dialog"]', '[role="menu"]',
  ].join(', ');
  const SCROLLABLE_UI_SELECTOR = [
    'ul', 'ol', '[role="list"]', '[role="listbox"]', '[role="option"]',
    '[role="menuitem"]', '[data-uia*="episode" i]', '[class*="episodeSelector" i]',
    '[class*="episode-list" i]', '[class*="episodeList" i]',
  ].join(', ');

  const overlay = document.createElement('div');
  overlay.className = 'netflix-sc-overlay';
  const button = document.createElement('button');
  button.className = 'netflix-sc-speed';
  button.type = 'button';
  button.innerHTML = `
    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" aria-hidden="true">
      <path d="M4 15.5a8 8 0 1 1 16 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <path d="M12 15.5l4.2-5.3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
      <circle cx="12" cy="15.5" r="1.6" fill="#fff"/>
    </svg>
  `;
  const tooltip = document.createElement('div');
  tooltip.className = 'netflix-sc-tooltip';
  tooltip.setAttribute('aria-hidden', 'true');
  overlay.append(button, tooltip);

  const volumeChip = document.createElement('div');
  volumeChip.className = 'netflix-sc-volume-chip';
  volumeChip.setAttribute('aria-hidden', 'true');

  let settings;
  let video = null;
  let watchPath = '';
  let episodeRate = null;
  let selectedRate = null;
  let recoverUntil = 0;
  let recoveriesLeft = 0;
  let awaitingEpisodePlayback = false;
  let refreshScheduled = false;
  let hideTimer;
  let volumeHideTimer;

  function findVideo() {
    let best = null;
    let largestArea = 0;
    for (const candidate of document.querySelectorAll('video')) {
      const { width, height } = candidate.getBoundingClientRect();
      if (width < 160 || height < 90 || getComputedStyle(candidate).visibility !== 'visible') continue;
      const area = width * height;
      if (area > largestArea || (area === largestArea && best.paused && !candidate.paused)) {
        best = candidate;
        largestArea = area;
      }
    }
    return best;
  }

  function showRate() {
    const text = `x${video.playbackRate.toFixed(2)}`;
    if (tooltip.textContent === text) return;
    tooltip.textContent = text;
    button.setAttribute('aria-label', `再生速度 ${text}、ホイールで変更、クリックでリセット`);
  }

  function hideControls() {
    clearTimeout(hideTimer);
    overlay.classList.remove('is-visible');
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!button.matches(':hover')) hideControls();
    }, settings.autoHideSeconds * 1000);
  }

  function isOverVideo(event) {
    const bounds = video.getBoundingClientRect();
    return event.clientX >= bounds.left && event.clientX <= bounds.right
      && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
  }

  // Do not turn a wheel gesture into volume control when Netflix presents
  // a scrollable episode list or another scrollable panel over the video.
  // Inspect the composed path so this also works through nested UI/shadow DOM.
  function isScrollableUi(event) {
    for (const node of event.composedPath()) {
      if (!(node instanceof Element)) continue;
      if (node === document.documentElement || node === document.body) continue;
      if (node.matches(SCROLLABLE_UI_SELECTOR)) return true;

      const style = getComputedStyle(node);
      const overflowY = style.overflowY;
      const overflowX = style.overflowX;
      const canScrollVertically = /^(auto|scroll|overlay)$/.test(overflowY)
        && node.scrollHeight > node.clientHeight + 1;
      const canScrollHorizontally = /^(auto|scroll|overlay)$/.test(overflowX)
        && node.scrollWidth > node.clientWidth + 1;
      if (canScrollVertically || canScrollHorizontally) return true;

      // Do not inspect the document root: page-level overflow is not a player
      // panel and should retain its native browser scrolling behavior.
      if (node === video) break;
    }
    return false;
  }
  function onPointerMove(event) {
    if (!video || !overlay.isConnected) return;
    if (!isOverVideo(event) && !event.composedPath().includes(button)) {
      hideControls();
      return;
    }
    overlay.classList.add('is-visible');
    scheduleHide();
  }

  function setRate(rate) {
    try {
      video.playbackRate = rate;
    } catch {
      selectedRate = null;
    }
    showRate();
  }

  function readEpisodeRate() {
    try {
      const rate = Number(sessionStorage.getItem(EPISODE_RATE_KEY));
      return rate > 0 && rate <= 16 ? rate : null;
    } catch {
      return null;
    }
  }

  function rememberEpisodeRate(rate) {
    episodeRate = rate;
    try {
      if (rate === null) sessionStorage.removeItem(EPISODE_RATE_KEY);
      else sessionStorage.setItem(EPISODE_RATE_KEY, String(rate));
    } catch {
      // Keep the in-memory value for episode changes within this document.
    }
  }

  function startRecovery(windowMs = RECOVERY_WINDOW_MS) {
    const now = performance.now();
    if (now >= recoverUntil) recoveriesLeft = MAX_RECOVERIES;
    recoverUntil = Math.max(recoverUntil, now + windowMs);
  }

  function recoverRate() {
    if (selectedRate === null || recoveriesLeft === 0 || video.playbackRate === selectedRate) return;
    recoveriesLeft -= 1;
    setRate(selectedRate);
  }

  function refresh() {
    refreshScheduled = false;
    const path = /^\/watch\/\d+(?:\/|$)/.test(location.pathname) ? location.pathname : '';
    const nextVideo = path ? findVideo() : null;
    if (!path && episodeRate !== null) rememberEpisodeRate(null);

    if (path !== watchPath) selectedRate = episodeRate;
    if (nextVideo !== video || path !== watchPath) {
      hideVolumeChip();
      video = nextVideo;
      watchPath = path;
      recoverUntil = 0;
      awaitingEpisodePlayback = false;
      if (video && selectedRate !== null) {
        awaitingEpisodePlayback = video.paused || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
        startRecovery(EPISODE_RECOVERY_WINDOW_MS);
        recoverRate();
      }
    }

    const fullscreen = document.fullscreenElement;
    // A fullscreen video element cannot display an HTML overlay inside it.
    if (!video || (fullscreen && (fullscreen === video || !fullscreen.contains(video)))) {
      hideControls();
      overlay.remove();
      hideVolumeChip();
      volumeChip.remove();
      return;
    }
    showRate();
    const host = fullscreen || document.body;
    if (host && overlay.parentElement !== host) host.append(overlay);
    if (host && volumeChip.parentElement !== host) host.append(volumeChip);
  }

  function scheduleRefresh() {
    if (refreshScheduled) return;
    refreshScheduled = true;
    requestAnimationFrame(refresh);
  }

  function onMediaEvent(event) {
    if (!(event.target instanceof HTMLVideoElement)) return;
    if (event.target !== video || location.pathname !== watchPath) {
      scheduleRefresh();
      return;
    }
    if (event.type === 'ratechange') {
      if (awaitingEpisodePlayback || video.seeking || performance.now() < recoverUntil) {
        recoverRate();
      } else if (video.playbackRate !== selectedRate) {
        // Honor a speed selected through Netflix's own controls.
        selectedRate = null;
        awaitingEpisodePlayback = false;
      }
    } else if (event.type === 'playing') {
      if (!awaitingEpisodePlayback) return;
      awaitingEpisodePlayback = false;
      recoveriesLeft = MAX_RECOVERIES;
      startRecovery(EPISODE_RECOVERY_WINDOW_MS);
      recoverRate();
    } else {
      startRecovery();
      if (event.type !== 'emptied' && event.type !== 'loadstart') recoverRate();
    }
    showRate();
  }

  function selectRate(rate) {
    selectedRate = rate;
    recoveriesLeft = MAX_RECOVERIES;
    startRecovery();
    setRate(rate);
    if (selectedRate !== null) rememberEpisodeRate(rate);
  }

  function hideVolumeChip() {
    clearTimeout(volumeHideTimer);
    volumeChip.classList.remove('is-visible');
  }

  function changeVolume(direction) {
    const current = video.muted ? 0 : video.volume;
    video.volume = Math.min(1, Math.max(0, current + direction * settings.volumeStep));
    if (video.muted && direction > 0) video.muted = false;

    volumeChip.textContent = video.muted ? 'ミュート' : String(Math.round(video.volume * 100));
    volumeChip.classList.add('is-visible');
    clearTimeout(volumeHideTimer);
    volumeHideTimer = setTimeout(hideVolumeChip, VOLUME_DISPLAY_MS);
  }

  function applyChipOpacity() {
    tooltip.style.opacity = settings.tooltipOpacity;
    volumeChip.style.setProperty('--netflix-sc-volume-opacity', settings.volumeTooltipOpacity);
  }

  window.addEventListener('wheel', (event) => {
    if (!video?.isConnected || location.pathname !== watchPath || !event.deltaY) return;
    const overSpeedButton = event.composedPath().includes(button);
    if (!overSpeedButton) {
      const target = event.target;
      if (!volumeChip.isConnected || event.ctrlKey || !isOverVideo(event)
          || (target instanceof Element && target.closest(PLAYER_CONTROL_SELECTOR))
          || isScrollableUi(event)) return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const direction = event.deltaY < 0 ? 1 : -1;
    if (!overSpeedButton) {
      changeVolume(direction);
      return;
    }
    const { wheelStep, minSpeed, maxSpeed, reverseWheel } = settings;
    const step = reverseWheel ? -wheelStep : wheelStep;
    const next = Math.min(maxSpeed, Math.max(minSpeed, video.playbackRate + direction * step));
    selectRate(Math.round(next * 100) / 100);
  }, { capture: true, passive: false });

  window.addEventListener('click', (event) => {
    if (!video || !event.composedPath().includes(button)) return;
    event.stopImmediatePropagation();
    selectRate(settings.defaultSpeed);
  }, true);

  window.VideoSpeedController.startSite('netflix', {
    init(initialSettings) {
      settings = initialSettings;
      episodeRate = readEpisodeRate();
      applyChipOpacity();
      new MutationObserver(scheduleRefresh).observe(document, { childList: true, subtree: true });
      window.navigation?.addEventListener('currententrychange', scheduleRefresh);
      window.addEventListener('resize', scheduleRefresh);
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerout', (event) => {
        if (!event.relatedTarget) hideControls();
      }, true);
      window.addEventListener('blur', hideControls);
      document.addEventListener('fullscreenchange', scheduleRefresh);
      for (const event of ['loadstart', 'emptied', 'loadedmetadata', 'play', 'playing', 'seeking', 'seeked', 'ratechange']) {
        document.addEventListener(event, onMediaEvent, true);
      }
      scheduleRefresh();
    },
    updateSettings(newSettings) {
      const delayChanged = settings.autoHideSeconds !== newSettings.autoHideSeconds;
      settings = newSettings;
      applyChipOpacity();
      if (delayChanged && overlay.classList.contains('is-visible')) scheduleHide();
    },
  });
})();
