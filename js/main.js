'use strict';
/* Little Green Man (Web) — direct landscape start, Retina canvas loop, iPhone/iPad multi-touch & keyboard. */

(function () {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const audio = new SoundEngine();
  const game = new Game(audio);

  /* ---------- Retina Canvas Setup (Y-UP 960x540) ---------- */
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  function resizeCanvas() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 120));

  /* ---------- Prevent Safari Pinch-Zoom & Double-Tap Zoom ---------- */
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  /* ---------- Touch Device Detection & Toggle ---------- */
  const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  const btnTouch = document.getElementById('btn-touch');
  let touchControlsVisible = isTouchDevice;

  function applyTouchVisibility() {
    document.body.classList.toggle('touch-controls-visible', touchControlsVisible);
    btnTouch.classList.toggle('touch-on', touchControlsVisible);
  }
  applyTouchVisibility();
  btnTouch.addEventListener('click', () => {
    touchControlsVisible = !touchControlsVisible;
    applyTouchVisibility();
  });

  /* ---------- Landscape Mode Enforcement (iPhone & iPad) ---------- */
  const overlayRotate = document.getElementById('overlay-rotate');
  const btnPlayPortrait = document.getElementById('btn-play-portrait');
  let allowPortrait = false;
  let pausedByRotate = false;

  function tryLockLandscape() {
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      screen.orientation.lock('landscape').catch(() => { /* iOS Safari ignores silently */ });
    }
  }

  function updateOrientationState() {
    const isPortrait = window.innerHeight > window.innerWidth;
    const shouldPromptRotate = isTouchDevice && isPortrait && !allowPortrait;

    overlayRotate.classList.toggle('hidden', !shouldPromptRotate);

    if (shouldPromptRotate) {
      if (!game.paused && game.canPause) {
        pausedByRotate = true;
        game.setPaused(true);
      }
    } else if (pausedByRotate) {
      pausedByRotate = false;
      game.setPaused(false);
    }
    syncDOM();
  }

  btnPlayPortrait.addEventListener('click', () => {
    unlockAudio();
    allowPortrait = true;
    updateOrientationState();
  });

  window.addEventListener('resize', updateOrientationState);
  window.addEventListener('orientationchange', () => setTimeout(updateOrientationState, 120));

  /* ---------- Silent First-Gesture Web Audio Unlock ---------- */
  const audioHint = document.getElementById('audio-hint');
  let audioUnlocked = false;

  function unlockAudio() {
    audio.init();
    if (!audioUnlocked && audio.ctx) {
      audioUnlocked = true;
      audioHint.classList.add('hidden');
      tryLockLandscape();
    }
  }

  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  /* ---------- Toolbar Buttons ---------- */
  const btnLofi = document.getElementById('btn-lofi');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');
  const btnRestart = document.getElementById('btn-restart');

  btnLofi.addEventListener('click', () => {
    unlockAudio();
    audio.setBgmEnabled(!audio.bgmEnabled);
    btnLofi.classList.toggle('lofi-on', audio.bgmEnabled);
  });

  btnMute.addEventListener('click', () => {
    unlockAudio();
    audio.setMuted(!audio.muted);
    btnMute.classList.toggle('muted', audio.muted);
    btnMute.textContent = audio.muted ? '🔇' : '🔊';
  });

  btnPause.addEventListener('click', () => {
    unlockAudio();
    pausedByRotate = false;
    game.togglePause();
    syncDOM();
  });

  btnRestart.addEventListener('click', () => {
    unlockAudio();
    pausedByRotate = false;
    game.resetLevel();
    syncDOM();
  });

  /* ---------- Overlay Buttons ---------- */
  const overlayPause = document.getElementById('overlay-pause');
  const overlayDead = document.getElementById('overlay-dead');

  document.getElementById('btn-resume').addEventListener('click', () => {
    unlockAudio();
    pausedByRotate = false;
    game.setPaused(false);
    syncDOM();
  });
  document.getElementById('btn-pause-restart').addEventListener('click', () => {
    unlockAudio();
    pausedByRotate = false;
    game.resetLevel();
    syncDOM();
  });
  document.getElementById('btn-respawn').addEventListener('click', () => {
    unlockAudio();
    game.retryFloor();
    syncDOM();
  });
  document.getElementById('btn-dead-restart').addEventListener('click', () => {
    unlockAudio();
    game.resetLevel();
    syncDOM();
  });

  /* ---------- Keyboard Input ---------- */
  const CODE_MAP = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    Space: 'space',
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    unlockAudio();

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!e.repeat) { pausedByRotate = false; game.togglePause(); syncDOM(); }
      return;
    }
    if (e.code === 'KeyR') {
      if (!e.repeat) { pausedByRotate = false; game.resetLevel(); syncDOM(); }
      return;
    }
    if (e.code === 'Enter') {
      if (!e.repeat) {
        if (game.paused && !pausedByRotate) { game.setPaused(false); syncDOM(); }
        else if (game.phase === 'pitDead') { game.retryFloor(); syncDOM(); }
      }
      return;
    }

    const mapped = CODE_MAP[e.code];
    if (mapped) game.press(mapped, true, e.repeat);
  });

  window.addEventListener('keyup', (e) => {
    const mapped = CODE_MAP[e.code];
    if (mapped) game.press(mapped, false);
  });

  /* ---------- Multi-Touch Virtual Buttons (Pointer Events) ---------- */
  function bindTouchButton(el, action) {
    const activePointers = new Set();

    function setDown(e) {
      e.preventDefault();
      unlockAudio();
      if (el.setPointerCapture) {
        try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      }
      const wasEmpty = activePointers.size === 0;
      activePointers.add(e.pointerId);
      if (wasEmpty) {
        el.classList.add('pressed');
        game.press(action, true, false);
      }
    }

    function setUp(e) {
      e.preventDefault();
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        el.classList.remove('pressed');
        game.press(action, false, false);
      }
    }

    el.addEventListener('pointerdown', setDown);
    el.addEventListener('pointerup', setUp);
    el.addEventListener('pointercancel', setUp);
    el.addEventListener('lostpointercapture', setUp);
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouchButton(document.getElementById('touch-left'), 'left');
  bindTouchButton(document.getElementById('touch-right'), 'right');
  bindTouchButton(document.getElementById('touch-up'), 'up');
  bindTouchButton(document.getElementById('touch-jump'), 'space');

  /* ---------- Auto-Pause on Tab Switch / Window Blur ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { game.autoPause(); syncDOM(); }
  });
  window.addEventListener('blur', () => {
    game.autoPause();
    syncDOM();
  });

  /* ---------- DOM HUD Synchronization ---------- */
  const elScore = document.getElementById('hud-score');
  const elBestScore = document.getElementById('hud-best-score');
  const pillScore = document.getElementById('pill-score');
  const pillFloor = document.getElementById('pill-floor');
  const elFloor = document.getElementById('hud-floor');
  const elSeason = document.getElementById('hud-season');
  const pillState = document.getElementById('pill-state');
  const pillCombo = document.getElementById('pill-combo');
  const elComboText = document.getElementById('hud-combo-text');
  const elComboMult = document.getElementById('hud-combo-mult');

  const elPauseStats = document.getElementById('pause-stats');
  const elPauseBest = document.getElementById('pause-best');
  const elDeadCard = document.getElementById('dead-card');
  const elDeadIcon = document.getElementById('dead-icon');
  const elDeadTitle = document.getElementById('dead-title');
  const elDeadHint = document.getElementById('dead-hint');
  const elDeadNewBest = document.getElementById('dead-new-best');
  const elDeadStats = document.getElementById('dead-stats');
  const elDeadBest = document.getElementById('dead-best');
  const btnRespawn = document.getElementById('btn-respawn');

  let lastHudKey = '';

  function syncDOM() {
    const h = game.hud;
    if (!h) return;

    const key = `${h.score}|${h.bestScore}|${h.bestFloor}|${h.floor}|${h.isOcean}|${h.season}|${h.hanging}|${h.combo}|${h.mult}|${h.paused}|${pausedByRotate}|${h.dead}|${h.deathReason}|${h.newBest}|${h.scoreBad}|${h.scoreGood}`;
    if (key === lastHudKey) return;
    lastHudKey = key;

    elScore.textContent = h.score;
    elBestScore.textContent = h.bestScore;
    pillScore.classList.toggle('score-good', h.scoreGood);
    pillScore.classList.toggle('score-bad', h.scoreBad);
    pillScore.classList.toggle('new-best', h.newBest);

    pillFloor.classList.toggle('ocean', h.isOcean);
    elFloor.textContent = h.isOcean ? `🌊 Floor ${h.floor} · Ocean` : `🪜 Floor ${h.floor}`;
    const sc = SEASONS[h.season];
    elSeason.textContent = `${sc.icon} ${sc.label}`;
    elSeason.style.color = sc.color;

    pillState.textContent = h.hanging ? 'HANGING' : 'ON_GROUND';
    pillState.classList.toggle('hanging', h.hanging);

    if (h.combo >= 2) {
      pillCombo.style.display = 'inline-flex';
      elComboText.textContent = `🔥 ${h.combo} Combo`;
      pillCombo.classList.toggle('high', h.mult >= 1.5 && h.mult < 2);
      pillCombo.classList.toggle('max', h.mult >= 2);
      if (h.mult > 1) {
        elComboMult.style.display = 'inline-block';
        elComboMult.firstElementChild.textContent = h.mult >= 2 ? '×2' : (h.mult >= 1.5 ? '×1.5' : '×1.25');
      } else {
        elComboMult.style.display = 'none';
      }
    } else {
      pillCombo.style.display = 'none';
    }

    btnPause.classList.toggle('paused', h.paused);
    btnPause.textContent = h.paused ? '▶' : '⏸';
    btnPause.disabled = h.dead;

    // Show manual pause overlay only when paused manually (not when rotate prompt is shown)
    overlayPause.classList.toggle('hidden', !h.paused || h.dead || pausedByRotate);
    if (h.paused && !h.dead && !pausedByRotate) {
      elPauseStats.textContent = `Floor ${h.floor}  •  Score: ${h.score}`;
      elPauseBest.textContent = `Best: Floor ${h.bestFloor}  •  Score ${h.bestScore}`;
    }

    // Death Overlay
    overlayDead.classList.toggle('hidden', !h.dead);
    if (h.dead) {
      elDeadCard.className = 'modal-card';
      if (h.deathReason === 'pitWater') {
        elDeadCard.classList.add('danger-water');
        elDeadIcon.textContent = '💧';
        elDeadTitle.textContent = 'Splashed Into the Water!';
        elDeadTitle.style.color = '#22d3ee';
        elDeadHint.style.display = 'none';
      } else if (h.deathReason === 'pitFire') {
        elDeadCard.classList.add('danger-fire');
        elDeadIcon.textContent = '🔥';
        elDeadTitle.textContent = 'Burned in the Fire!';
        elDeadTitle.style.color = '#fb923c';
        elDeadHint.style.display = 'none';
      } else if (h.deathReason === 'outOfBreath') {
        elDeadCard.classList.add('danger-water');
        elDeadIcon.textContent = '🫧';
        elDeadTitle.textContent = 'Out of Breath!';
        elDeadTitle.style.color = '#22d3ee';
        elDeadHint.style.display = 'block';
      } else {
        elDeadCard.classList.add('danger-red');
        elDeadIcon.textContent = '⚠️';
        elDeadTitle.textContent = 'You Fell Into a Pit!';
        elDeadTitle.style.color = '#f87171';
        elDeadHint.style.display = 'none';
      }
      elDeadNewBest.style.display = h.newBest ? 'inline-block' : 'none';
      elDeadStats.textContent = `Floor ${h.floor}  •  Score: ${h.score}`;
      elDeadBest.textContent = `Best: Floor ${h.bestFloor}  •  Score ${h.bestScore}`;
      btnRespawn.textContent = `Respawn Floor ${h.floor}`;
    }
  }

  /* ---------- Start Directly in Game + Check Orientation ---------- */
  game.start();
  updateOrientationState();
  syncDOM();

  /* ---------- Main 60/120fps Loop ---------- */
  let lastTS = 0;
  function frame(ts) {
    if (!lastTS) lastTS = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTS) / 1000));
    lastTS = ts;

    game.update(dt);
    syncDOM();

    // Render world in Y-UP 960x540 space scaled cleanly by dpr
    ctx.setTransform(dpr, 0, 0, -dpr, 0, H * dpr);
    game.draw(ctx);

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
