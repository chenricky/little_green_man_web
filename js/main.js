'use strict';
/* Little Green Man (Web) — bootstrap, Retina canvas loop, HUD sync, keyboard & iPad multi-touch controls. */

(function () {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const audio = new SoundEngine();
  const game = new Game(audio);
  game.syncHud();

  /* ---------- Retina Canvas Setup (Y-UP 960x540) ---------- */
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  function resizeCanvas() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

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

  /* ---------- Audio Unlock Helper ---------- */
  function unlockAudio() {
    audio.init();
  }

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
    game.togglePause();
    syncDOM();
  });

  btnRestart.addEventListener('click', () => {
    unlockAudio();
    if (!game.running) startGame();
    else game.resetLevel();
    syncDOM();
  });

  /* ---------- Overlay Buttons ---------- */
  const overlayStart = document.getElementById('overlay-start');
  const overlayPause = document.getElementById('overlay-pause');
  const overlayDead = document.getElementById('overlay-dead');

  document.getElementById('start-best-floor').textContent = game.records.bestFloor;
  document.getElementById('start-best-score').textContent = game.records.bestScore;

  function startGame() {
    unlockAudio();
    overlayStart.classList.add('hidden');
    game.start();
    syncDOM();
  }

  document.getElementById('btn-start-play').addEventListener('click', startGame);
  document.getElementById('btn-resume').addEventListener('click', () => { unlockAudio(); game.setPaused(false); syncDOM(); });
  document.getElementById('btn-pause-restart').addEventListener('click', () => { unlockAudio(); game.resetLevel(); syncDOM(); });
  document.getElementById('btn-respawn').addEventListener('click', () => { unlockAudio(); game.retryFloor(); syncDOM(); });
  document.getElementById('btn-dead-restart').addEventListener('click', () => { unlockAudio(); game.resetLevel(); syncDOM(); });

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

    if (!game.running) {
      if (e.code === 'Space' || e.code === 'Enter') startGame();
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!e.repeat) { game.togglePause(); syncDOM(); }
      return;
    }
    if (e.code === 'KeyR') {
      if (!e.repeat) { game.resetLevel(); syncDOM(); }
      return;
    }
    if (e.code === 'Enter') {
      if (!e.repeat) {
        if (game.paused) { game.setPaused(false); syncDOM(); }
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
      if (!game.running) { startGame(); return; }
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

    const key = `${h.score}|${h.bestScore}|${h.bestFloor}|${h.floor}|${h.isOcean}|${h.season}|${h.hanging}|${h.combo}|${h.mult}|${h.paused}|${h.dead}|${h.deathReason}|${h.newBest}|${h.scoreBad}|${h.scoreGood}`;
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
    btnPause.disabled = h.dead || !game.running;

    // Pause Overlay
    overlayPause.classList.toggle('hidden', !h.paused || h.dead);
    if (h.paused && !h.dead) {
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
      btnRespawn.textContent = `Respawn Floor ${h.floor} (Enter)`;
    }
  }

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

  syncDOM();
  requestAnimationFrame(frame);
})();
