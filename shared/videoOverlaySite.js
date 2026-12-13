(function () {
  const controller = window.VideoSpeedController;

  controller.createOverlaySite = function ({ site, videoSelectors }) {
    const overlay = document.createElement('div');
    overlay.className = 'vsc-overlay';
    const button = document.createElement('button');
    button.className = 'vsc-speed-button';
    button.type = 'button';
    button.setAttribute('aria-label', '再生速度。ホイールで変更、クリックでリセット');
    button.innerHTML = `
      <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" aria-hidden="true">
        <path d="M4 15.5a8 8 0 1 1 16 0" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 15.5l4.2-5.3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <circle cx="12" cy="15.5" r="1.6" fill="#fff"/>
      </svg>
    `;
    const tooltip = document.createElement('div');
    tooltip.className = 'vsc-speed-tooltip';
    tooltip.setAttribute('aria-hidden', 'true');
    overlay.append(button, tooltip);

    let settings = controller.defaults[site];
    let video = null;
    let selectedRate = null;
    let recoverUntil = 0;
    let recoveriesLeft = 0;
    let hideTimer = null;
    let refreshScheduled = false;
    let observedVideo = null;
    let observedHost = null;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleRefresh)
      : null;

    function clampRate(rate) {
      return Math.min(settings.maxSpeed, Math.max(settings.minSpeed, rate));
    }

    function findVideo() {
      for (const selector of videoSelectors) {
        const candidates = Array.from(document.querySelectorAll(selector)).filter((candidate) => {
          if (!(candidate instanceof HTMLVideoElement) || !candidate.isConnected) return false;
          const rect = candidate.getBoundingClientRect();
          const style = getComputedStyle(candidate);
          return rect.width >= 120 && rect.height >= 68
            && style.display !== 'none' && style.visibility !== 'hidden'
            && style.opacity !== '0';
        });
        if (!candidates.length) continue;

        return candidates.reduce((best, candidate) => {
          const rect = candidate.getBoundingClientRect();
          const area = rect.width * rect.height;
          const score = area * (candidate.paused ? 1 : 1.25)
            * (candidate.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? 1.1 : 1);
          if (!best || score > best.score) return { video: candidate, score };
          return best;
        }, null).video;
      }
      return null;
    }

    function updatePosition() {
      if (!video || !video.isConnected) return;
      const rect = video.getBoundingClientRect();
      const overlayRect = overlay.getBoundingClientRect();
      const overlayWidth = Math.max(overlayRect.width, overlay.offsetWidth, button.offsetWidth);
      const overlayHeight = Math.max(overlayRect.height, overlay.offsetHeight, button.offsetHeight);

      // Keep the entire chip + button group inside the visible video rectangle.
      // X/Y are pixel offsets from the default lower-right anchor. Clamping is
      // recalculated from the current video rectangle, so fullscreen and resize
      // do not retain stale viewport coordinates.
      const minLeft = Math.max(8, rect.left + 8);
      const maxLeft = Math.max(minLeft, Math.min(
        window.innerWidth - overlayWidth - 8,
        rect.right - overlayWidth - 8,
      ));
      const baseLeft = rect.right - overlayWidth - 12;
      const left = Math.min(maxLeft, Math.max(minLeft, baseLeft + (settings.positionX || 0)));

      const minTop = Math.max(8, rect.top + 8);
      const maxTop = Math.max(minTop, Math.min(
        window.innerHeight - overlayHeight - 8,
        rect.bottom - overlayHeight - 8,
      ));
      const baseTop = rect.bottom - 92;
      const top = Math.min(maxTop, Math.max(minTop, baseTop + (settings.positionY || 0)));

      overlay.style.left = left + 'px';
      overlay.style.top = top + 'px';
    }

    function showRate() {
      if (!video) return;
      const label = 'x' + video.playbackRate.toFixed(2);
      if (tooltip.textContent !== label) tooltip.textContent = label;
      button.setAttribute('aria-label', '再生速度 ' + label + '。ホイールで変更、クリックでリセット');
    }

    function hideControls() {
      clearTimeout(hideTimer);
      overlay.classList.remove('is-visible');
    }

    function scheduleHide() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!button.matches(':hover') && !button.matches(':focus-visible')) hideControls();
      }, settings.autoHideSeconds * 1000);
    }

    function showControls() {
      if (!video || !overlay.isConnected) return;
      showRate();
      updatePosition();
      overlay.classList.add('is-visible');
      scheduleHide();
    }

    function startRecovery(duration = 1200) {
      const now = performance.now();
      if (now >= recoverUntil) recoveriesLeft = 4;
      recoverUntil = Math.max(recoverUntil, now + duration);
    }

    function recoverRate() {
      if (!video || selectedRate === null || recoveriesLeft <= 0) return;
      if (Math.abs(video.playbackRate - selectedRate) < 0.001) return;
      recoveriesLeft -= 1;
      try {
        video.playbackRate = selectedRate;
      } catch (error) {
        console.debug('再生速度を復元できませんでした。', error);
      }
    }

    function selectRate(rate) {
      if (!video) return;
      selectedRate = clampRate(rate);
      startRecovery();
      try {
        video.playbackRate = selectedRate;
      } catch (error) {
        selectedRate = null;
        console.warn('再生速度を変更できませんでした。', error);
      }
      showRate();
    }

    function updateResizeTargets(host) {
      if (!resizeObserver || (observedVideo === video && observedHost === host)) return;
      resizeObserver.disconnect();
      observedVideo = video;
      observedHost = host;
      if (video) {
        resizeObserver.observe(video);
        const player = video.closest('.bpx-player-container, .com-vod-VODPlayer, .com-a-Player, .com-live-LivePlayer');
        if (player) resizeObserver.observe(player);
        else if (video.parentElement) resizeObserver.observe(video.parentElement);
      }
      if (host && host !== document.body) resizeObserver.observe(host);
    }

    function scheduleRefresh() {
      if (refreshScheduled) return;
      refreshScheduled = true;
      requestAnimationFrame(refresh);
    }

    function refresh() {
      refreshScheduled = false;
      const nextVideo = findVideo();
      if (nextVideo !== video) {
        video = nextVideo;
        recoverUntil = 0;
        recoveriesLeft = 0;
        if (video && selectedRate !== null) {
          startRecovery();
          try {
            video.playbackRate = selectedRate;
          } catch (error) {
            console.debug('動画切り替え後に速度を復元できませんでした。', error);
          }
        }
      }

      const fullscreen = document.fullscreenElement;
      // A video element used as the fullscreen root cannot host a DOM overlay.
      // Site player-container fullscreen is supported and is the normal path.
      if (!video || fullscreen === video) {
        updateResizeTargets(null);
        hideControls();
        overlay.remove();
        return;
      }

      const host = fullscreen && fullscreen.contains(video) ? fullscreen : document.body;
      if (host && overlay.parentElement !== host) host.append(overlay);
      updateResizeTargets(host);
      showRate();
      if (overlay.classList.contains('is-visible')) updatePosition();
    }

    function onPointerMove(event) {
      if (!video || !video.isConnected) return;
      const rect = video.getBoundingClientRect();
      const overVideo = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (overVideo || event.composedPath().includes(button)) {
        showControls();
      } else {
        hideControls();
      }
    }

    function onMediaEvent(event) {
      if (!(event.target instanceof HTMLVideoElement)) return;
      if (event.target !== video) {
        scheduleRefresh();
        return;
      }

      if (event.type === 'ratechange') {
        if (selectedRate !== null) {
          if (video.seeking || performance.now() < recoverUntil) {
            recoverRate();
          } else if (Math.abs(video.playbackRate - selectedRate) >= 0.001) {
            selectedRate = null;
          }
        }
      } else if (event.type === 'seeking' || event.type === 'seeked') {
        if (selectedRate !== null) {
          startRecovery();
          recoverRate();
        }
      } else if (event.type === 'play' || event.type === 'playing') {
        if (selectedRate !== null) {
          startRecovery();
          recoverRate();
        }
      } else if (event.type === 'loadstart' || event.type === 'emptied' || event.type === 'loadedmetadata') {
        if (selectedRate !== null) {
          startRecovery(1800);
          recoverRate();
        }
        scheduleRefresh();
      }
      showRate();
    }

    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      selectRate(settings.defaultSpeed);
      showControls();
    });

    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') showControls();
    });

    window.addEventListener('wheel', (event) => {
      if (!video || !event.deltaY || !event.composedPath().includes(button)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const direction = event.deltaY < 0 ? 1 : -1;
      const adjustedDirection = settings.reverseWheel ? -direction : direction;
      const nextRate = clampRate(video.playbackRate + adjustedDirection * settings.wheelStep);
      selectRate(Math.round(nextRate * 100) / 100);
      showControls();
    }, { capture: true, passive: false });

    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerout', (event) => {
      if (!event.relatedTarget) hideControls();
    }, true);
    window.addEventListener('blur', hideControls);
    window.addEventListener('resize', scheduleRefresh);
    window.addEventListener('scroll', scheduleRefresh, true);
    window.addEventListener('popstate', scheduleRefresh);
    window.addEventListener('hashchange', scheduleRefresh);
    window.navigation?.addEventListener('currententrychange', scheduleRefresh);
    document.addEventListener('fullscreenchange', scheduleRefresh);
    for (const event of ['loadstart', 'emptied', 'loadedmetadata', 'play', 'playing', 'seeking', 'seeked', 'ratechange']) {
      document.addEventListener(event, onMediaEvent, true);
    }

    function init(initialSettings) {
      settings = initialSettings;
      tooltip.style.opacity = settings.tooltipOpacity;
      const observer = new MutationObserver(scheduleRefresh);
      observer.observe(document, { childList: true, subtree: true });
      scheduleRefresh();
    }

    function updateSettings(newSettings) {
      const delayChanged = settings.autoHideSeconds !== newSettings.autoHideSeconds;
      const positionChanged = settings.positionX !== newSettings.positionX
        || settings.positionY !== newSettings.positionY;
      settings = newSettings;
      tooltip.style.opacity = settings.tooltipOpacity;
      if (delayChanged && overlay.classList.contains('is-visible')) scheduleHide();
      if (positionChanged && overlay.classList.contains('is-visible')) updatePosition();
    }

    return { init, updateSettings };
  };
})();
