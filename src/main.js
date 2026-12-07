import { SoundEngine } from './audio.js';
import { Game } from './game.js';
import { Garden } from './garden.js';
import { W, H, SEASONS, WC, FloorLayout } from './level.js';
import * as THREE from 'three';

/* Little Green Man (Web) — direct landscape start, Retina canvas loop, iPhone/iPad multi-touch & keyboard. */

// handy for debugging and automated tests (the page itself never reads these)
Object.assign(window, { Game, WC, FloorLayout });

(function () {
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const audio = new SoundEngine();
  const game = new Game(audio);
  const garden = new Garden(game, audio);
  let appMode = 'run';   // 'run' = side-scrolling adventure, 'garden' = Garden Walk
  window.__garden = garden;

  /* ---------- Retina Canvas Setup (Y-UP 960x540) ---------- */
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  let dprCap = coarse ? 1.5 : 2;   // phones render fewer pixels so 3D stays smooth
  let dpr = Math.min(dprCap, window.devicePixelRatio || 1);
  // Phones held upright get a tall stage (filling the screen above the controls); everything else stays 16:9.
  const stageEl = document.querySelector('.stage');
  const portraitMQ = window.matchMedia ? window.matchMedia('(orientation: portrait) and (pointer: coarse)') : { matches: false };
  const view = { portrait: false, pxW: W, pxH: H };
  function resizeCanvas() {
    dpr = Math.min(dprCap, window.devicePixelRatio || 1);
    view.portrait = portraitMQ.matches;
    game.portraitView = view.portrait;
    game.charScale = 1;   // characters keep their true size in every mode (a 2x visual-only scale broke the sense of physics/obstacle size)
    if (view.portrait) {
      const r = stageEl.getBoundingClientRect();
      view.pxW = Math.max(2, Math.round(r.width * dpr));
      view.pxH = Math.max(2, Math.round(r.height * dpr));
    } else {
      view.pxW = Math.round(W * dpr);
      view.pxH = Math.round(H * dpr);
    }
    if (canvas.width !== view.pxW) canvas.width = view.pxW;
    if (canvas.height !== view.pxH) canvas.height = view.pxH;
    if (game.t3) game.resize3D(view.pxW, view.pxH, view.portrait);
    garden.resize(view.pxW, view.pxH, view.portrait);
  }
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 120));
  if (window.ResizeObserver) new ResizeObserver(() => resizeCanvas()).observe(stageEl);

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

  // Small phones (iPhone etc.) play best in portrait now: the game fills the tall screen and the controls sit under the thumbs.
  const isSmallPhone = isTouchDevice && Math.min(screen.width || 9999, screen.height || 9999, window.innerWidth, window.innerHeight) <= 520;
  (function configureLanding() {
    const dev = document.getElementById('rotate-device'), title = document.getElementById('rotate-title');
    const sub = document.getElementById('rotate-sub'), hint = document.getElementById('rotate-hint');
    if (!isSmallPhone) return;       // tablets keep the original "landscape is best" message
    dev.classList.add('upright');
    title.innerHTML = '<span class="rotate-badge">★ 推薦 Recommended</span><br>直向遊玩，體驗最佳';
    sub.innerHTML = 'iPhone 等小螢幕手機最適合<strong>直向</strong>遊玩：畫面更大、角色更清楚，操作鈕就在拇指旁邊。<br>Portrait is the best way to play on iPhone and other small phones.';
    btnPlayPortrait.className = 'btn-primary';
    btnPlayPortrait.innerHTML = '▶ 直向開始遊玩<small>Play in Portrait · Recommended</small>';
    hint.textContent = '想橫放也可以：把手機轉過來就會自動切換。 Landscape works too — just rotate your phone.';
  })();

  function tryLockLandscape() {
    if (isSmallPhone) return;        // do not force small phones into landscape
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
    if (!audioUnlocked && (audio.ctx || audio._ac)) {
      audioUnlocked = true;
      audioHint.classList.add('hidden');
      tryLockLandscape();
    }
  }

  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  /* ---------- Title screen: floats over the live scene; first key / tap starts a fresh run ---------- */
  const elTitle = document.getElementById('overlay-title');
  let titleOn = !/[?&]notitle\b/.test(location.search);
  if (!titleOn) elTitle.classList.add('hidden');
  else {
    const r = game.records;
    document.getElementById('ts-best').textContent = r && (r.bestFloor > 1 || r.bestScore > 100) ? `👑 最高 Best · Floor ${r.bestFloor} · ⭐ ${r.bestScore}` : '';
    if (isTouchDevice) { document.getElementById('ts-start-text').textContent = '▶ 點一下開始'; document.getElementById('ts-start-sub').textContent = 'Tap to start'; }
  }
  game.loadLantern();
  let selMode = 'run';
  try { selMode = localStorage.getItem('lgm.mode') === 'garden' ? 'garden' : 'run'; } catch (e) {}
  const modeBtns = [...document.querySelectorAll('.ts-mode')];
  const markMode = () => modeBtns.forEach((b) => b.classList.toggle('sel', b.dataset.mode === selMode));
  markMode();
  modeBtns.forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); selMode = b.dataset.mode; try { localStorage.setItem('lgm.mode', selMode); } catch (_) {} markMode(); b.blur(); }));
  const charBtns = [...document.querySelectorAll('.ts-char')];
  const markChar = () => charBtns.forEach((b) => b.classList.toggle('sel', b.dataset.char === game.character));
  markChar();
  charBtns.forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); game.setCharacter(b.dataset.char); markChar(); b.blur(); }));
  function startFromTitle() {
    if (!titleOn || !overlayRotate.classList.contains('hidden')) return false;
    titleOn = false;
    unlockAudio();
    elTitle.classList.add('leaving');
    setTimeout(() => elTitle.classList.add('hidden'), 480);
    if (selMode === 'garden') setMode('garden'); else { game.resetLevel(); syncDOM(); }
    return true;
  }
  const swallowForTitle = (e) => {
    if (!titleOn) return;
    const t = e.target;
    if (t && t.closest && (t.closest('.toolbar') || t.closest('#overlay-rotate') || (e.type !== 'keydown' && (t.closest('.ts-chars') || t.closest('.ts-modes'))))) return;
    if (startFromTitle()) { e.stopImmediatePropagation(); e.preventDefault && e.cancelable && e.preventDefault(); }
  };
  window.addEventListener('pointerdown', swallowForTitle, { capture: true });
  window.addEventListener('touchstart', swallowForTitle, { capture: true, passive: false });
  window.addEventListener('keydown', (e) => { if (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || e.key.startsWith('F')) return; swallowForTitle(e); }, { capture: true });

  /* ---------- Toolbar Buttons ---------- */
  const btnLofi = document.getElementById('btn-lofi');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');
  const btnRestart = document.getElementById('btn-restart');

  const btn3d = document.getElementById('btn-3d');
  const glCanvas = document.getElementById('gl-canvas');
  function set3D(on) {
    if (on && !game.t3) {
      try {
        if (typeof THREE === 'undefined') throw new Error('three.js missing');
        game.init3D(glCanvas, view.pxW, view.pxH, view.portrait);
      } catch (err) { console.warn('3D unavailable, using 2D', err); on = false; }
    }
    game.mode3d = on;
    glCanvas.style.display = on ? 'block' : 'none';
    btn3d.classList.toggle('lofi-on', on);
    garden.set3D(on);
  }
  let saved3d = '1';
  try { saved3d = localStorage.getItem('lgm-3d') || '1'; } catch (e) {}
  set3D(saved3d !== '0');
  btn3d.addEventListener('click', () => {
    set3D(!game.mode3d);
    try { localStorage.setItem('lgm-3d', game.mode3d ? '1' : '0'); } catch (e) {}
  });

  const btnMode = document.getElementById('btn-mode');
  function setMode(m) {
    if (m === appMode) return;
    appMode = m;
    resetTouchControls();
    document.body.classList.toggle('mode-garden', m === 'garden');
    btnMode.innerHTML = m === 'garden' ? '<span>🪜</span><span class="lbl"> 冒險</span>' : '<span>🌸</span><span class="lbl"> 庭園</span>';
    if (m === 'garden') {
      garden.enter(view.pxW, view.pxH, view.portrait, game.mode3d);
      touchJumpLabel.textContent = 'SPIN'; touchJumpSub.textContent = '轉圈';
    } else {
      garden.exit();
      lastHudKey = ''; lastBattleKey = '';
      syncDOM();
    }
  }
  btnMode.addEventListener('click', () => {
    unlockAudio();
    if (titleOn) startFromTitle();
    setMode(appMode === 'garden' ? 'run' : 'garden');
    btnMode.blur();
  });
  window.__setMode = setMode;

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

  // Tapping the dimmed area outside the card also resumes (handy on phones)
  overlayPause.addEventListener('click', (e) => {
    if (e.target !== overlayPause) return;
    unlockAudio();
    pausedByRotate = false;
    game.setPaused(false);
    syncDOM();
  });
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
    if (appMode === 'garden') { garden.key(e.code, true); return; }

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
    if (appMode === 'garden') { garden.key(e.code, false); return; }
    const mapped = CODE_MAP[e.code];
    if (mapped) game.press(mapped, false);
  });

  /* ---------- Floating Multi-Touch Controls (Pointer Events) ---------- */
  const PAD_DEADZONE = 14;        // px around the pad centre that registers no direction
  const PAD_VERTICAL_BIAS = 1.25; // |dy| must exceed |dx| * this to count as up/down (horizontal priority)

  // Every touch control registers a "reset" so a lost pointer (tab switch, notification shade, system gesture,
  // rotation, a missed pointerup...) can never leave the game thinking a direction / the jump button is held.
  const touchResets = [];
  let padKeepAlive = () => {};
  function resetTouchControls() { for (const fn of touchResets) fn(); }

  // Left hand: one 4-way swipe pad -> left / right / up (climb) / down
  (function bindSwipePad() {
    const pad = document.getElementById('touch-pad');
    const knob = document.getElementById('touch-knob');
    const hints = {
      up: pad.querySelector('.t-pad-hint.up'),
      down: pad.querySelector('.t-pad-hint.down'),
      left: pad.querySelector('.t-pad-hint.left'),
      right: pad.querySelector('.t-pad-hint.right'),
    };
    let pointerId = null;
    let dir = null;

    function setDir(next) {
      if (next !== dir) {
        if (dir) { game.press(dir, false); hints[dir].classList.remove('on'); }
        if (next) hints[next].classList.add('on');
        dir = next;
      }
      if (dir) game.press(dir, true);
    }

    function track(e) {
      const r = pad.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const maxR = r.width / 2 - 14;
      const dist = Math.hypot(dx, dy);
      const k = dist > maxR ? maxR / dist : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      if (appMode === 'garden') {
        const f = dist < PAD_DEADZONE ? 0 : Math.min(1, dist / maxR);
        garden.setStick(dist ? (dx / dist) * f : 0, dist ? (dy / dist) * f : 0);
        return;
      }

      let next = null;
      if (dist >= PAD_DEADZONE) {
        if (Math.abs(dy) > Math.abs(dx) * PAD_VERTICAL_BIAS) next = dy < 0 ? 'up' : 'down';
        else next = dx < 0 ? 'left' : 'right';
      }
      setDir(next);
    }

    function reset() {
      pointerId = null;
      pad.classList.remove('active');
      knob.style.transform = '';
      garden.setStick(0, 0);
      for (const k in hints) hints[k].classList.remove('on');
      if (dir) { const d = dir; dir = null; game.press(d, false); }
    }
    touchResets.push(reset);

    // Held finger keeps the direction alive even after a pause/resume (press() is ignored while paused).
    padKeepAlive = () => { if (dir && pointerId !== null) game.press(dir, true); };

    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      unlockAudio();
      if (pointerId !== null && pointerId !== e.pointerId) reset(); // stale pointer that never got its pointerup: take over
      pointerId = e.pointerId;
      try { pad.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      pad.classList.add('active');
      track(e);
    });
    // Listen on window too: if pointer capture silently fails (some mobile browsers) the pad keeps working.
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId) return;
      e.preventDefault();
      track(e);
    }, { passive: false });
    const end = (e) => { if (e.pointerId === pointerId) reset(); };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    pad.addEventListener('lostpointercapture', end);
    pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
  })();

  // Right hand: single action button. It feeds the game's existing Space state machine,
  // which already gives a zero-delay jump on the first tap, hold-to-jump-higher,
  // and a 300 ms double-tap that hangs (or drops while HANGING) and then resets the timer.
  const touchJump = document.getElementById('touch-jump');
  const touchJumpLabel = document.getElementById('touch-jump-label');
  const touchJumpSub = document.getElementById('touch-jump-sub');
  (function bindActionButton(el) {
    let ptr = null;
    function reset() {
      ptr = null;
      el.classList.remove('pressed');
      if (game.keys.space) game.press('space', false, false);
    }
    touchResets.push(reset);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      unlockAudio();
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      if (ptr !== null) {
        // a second finger while the first is still "down": ignore it; a stale first pointer is replaced
        if (ptr !== e.pointerId && game.keys.space) return;
        reset();
      }
      ptr = e.pointerId;
      el.classList.add('pressed');
      if (appMode === 'garden') { garden.spin(); return; }
      game.press('space', true, false);
    });
    const end = (e) => { if (e.pointerId === ptr) { e.preventDefault(); reset(); } };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  })(touchJump);

  // Belt and braces: whenever every finger is off the screen, or the page loses focus, release everything.
  const allFingersUp = (e) => { if (!e.touches || e.touches.length === 0) resetTouchControls(); };
  window.addEventListener('touchend', allFingersUp, { passive: true });
  window.addEventListener('touchcancel', allFingersUp, { passive: true });
  window.addEventListener('pagehide', resetTouchControls);
  window.addEventListener('orientationchange', resetTouchControls);

  /* ---------- Auto-Pause on Tab Switch / Window Blur ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resetTouchControls(); if (appMode === 'run') { game.autoPause(); syncDOM(); } }
  });
  window.addEventListener('blur', () => {
    resetTouchControls();
    if (appMode === 'run') { game.autoPause(); syncDOM(); }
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

  /* ---------- Boss battle HUD (boss HP bar, hearts, banner, screen fade): cheap, runs every frame ---------- */
  const elBossHud = document.getElementById('boss-hud'), elBossFill = document.getElementById('boss-bar-fill');
  const elFlash = document.getElementById('boss-flash');
  const elHearts = document.getElementById('hearts'), elBanner = document.getElementById('boss-banner'), elFade = document.getElementById('screen-fade');
  let lastBattleKey = '';
  const elEnding = document.getElementById('ending'), elEndImg = document.getElementById('ending-img');
  const elEndTitle = document.getElementById('ending-title'), elEndSub = document.getElementById('ending-sub'), elEndSave = document.getElementById('ending-save');
  let endingShownAt = 0, endingKey = '';
  function syncEndingDOM(h) {
    const e = h.ending;
    const key = e ? e.kind + e.img.length : '';
    if (key === endingKey) return;
    endingKey = key;
    elEnding.classList.toggle('hidden', !e);
    if (!e) { elEndImg.removeAttribute('src'); return; }
    endingShownAt = performance.now();
    elEnding.classList.toggle('win', e.kind === 'win');
    elEndImg.src = e.img;
    elEndSave.href = e.img;
    elEndTitle.textContent = e.kind === 'win' ? '🏆 BOSS DEFEATED!  打敗大魔王' : '💀 DEFEATED…  被大魔王擊敗';
    elEndSub.textContent = e.kind === 'win' ? `Floor ${e.floor}  ·  +${e.gain}  ·  Score ${e.score}` : `Floor ${e.floor}  ·  you will respawn on this floor`;
    // restart the pop / flash animations
    elEnding.classList.remove('shoot'); void elEnding.offsetWidth; elEnding.classList.add('shoot');
  }
  elEnding.addEventListener('click', (ev) => {
    if (ev.target === elEndSave) return;                 // saving the photo must not dismiss it
    if (performance.now() - endingShownAt < 700) return; // ignore the tap that was still part of the fight
    game.finishEnding();
    syncDOM();
  });

  function syncBattleDOM() {
    const h = game.hud;
    if (!h) return;
    syncEndingDOM(h);
    const b = h.battle;
    const inFight = !!b && b.state !== 'in';
    const key = b ? `${b.state}|${b.hp}|${b.hearts}|${b.banner}` : 'none';
    if (key !== lastBattleKey) {
      lastBattleKey = key;
      const wasHidden = elBossHud.classList.contains('hidden');
      elBossHud.classList.toggle('hidden', !inFight);
      if (inFight && wasHidden && b.state === 'fight') { elBossHud.classList.remove('fill-in'); void elBossHud.offsetWidth; elBossHud.classList.add('fill-in'); }
      stageEl.classList.toggle('cine-on', !!b && b.state === 'in' && b.banner === 1);
      if (b && b.banner) { elFlash.classList.remove('go'); void elFlash.offsetWidth; elFlash.classList.add('go'); }
      elHearts.classList.toggle('hidden', !b);
      elBanner.classList.toggle('hidden', !(b && b.banner));
      if (b) {
        elBossFill.style.width = (100 * b.hp / b.maxHp) + '%';
        elBossHud.classList.toggle('angry', b.hp <= b.maxHp / 2);
        elHearts.textContent = '❤️'.repeat(Math.max(0, b.hearts)) + '🖤'.repeat(Math.max(0, b.maxHearts - b.hearts));
      }
      // Single tap = jump, double tap = axe swing (no ceiling to grab in the arena)
      touchJumpSub.textContent = b ? '2× Axe' : (h.hanging ? '2× Tap' : '2× Hang');
      lastHudKey = '';   // force the regular HUD refresh to re-run so it does not overwrite the label
    }
    const f = Math.max(0, Math.min(1, h.fade || 0));
    elFade.style.opacity = f.toFixed(2);
  }

  function syncDOM() {
    const h = game.hud;
    if (!h) return;
    syncBattleDOM();
    audio.setBoss(h.battle);

    const key = `${h.score}|${h.bestScore}|${h.bestFloor}|${h.floor}|${h.isOcean}|${h.isGrove}|${h.season}|${h.hanging}|${h.combo}|${h.mult}|${h.paused}|${pausedByRotate}|${h.dead}|${h.deathReason}|${h.newBest}|${h.scoreBad}|${h.scoreGood}`;
    if (key === lastHudKey) return;
    lastHudKey = key;

    elScore.textContent = h.score;
    elBestScore.textContent = h.bestScore;
    pillScore.classList.toggle('score-good', h.scoreGood);
    pillScore.classList.toggle('score-bad', h.scoreBad);
    pillScore.classList.toggle('new-best', h.newBest);

    pillFloor.classList.toggle('ocean', h.isOcean);
    elFloor.textContent = h.isOcean ? `🌊 Floor ${h.floor} · Ocean` : h.isGrove ? `🌳 Floor ${h.floor} · Grove` : `🪜 Floor ${h.floor}`;
    const sc = SEASONS[h.season];
    elSeason.textContent = `${sc.icon} ${sc.label}`;
    elSeason.style.color = sc.color;

    pillState.textContent = h.hanging ? 'HANGING' : 'ON_GROUND';
    pillState.classList.toggle('hanging', h.hanging);

    touchJumpLabel.textContent = h.isGrove ? 'CHOP' : (h.hanging ? 'DROP' : 'JUMP');
    touchJumpSub.textContent = h.isGrove ? '🪓 Axe' : (h.battle ? '2× Axe' : (h.hanging ? '2× Tap' : '2× Hang'));
    touchJump.classList.toggle('hanging', h.hanging);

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
  if (!titleOn && /[?&]mode=garden\b/.test(location.search)) setMode('garden');
  updateOrientationState();
  syncDOM();

  /* ---------- Small toast (used when the game changes something on its own) ---------- */
  let toastEl = null, toastTimer = 0;
  function showToast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 4200);
  }

  /* ---------- Adaptive quality (keeps phones responsive: drop shadows -> lower resolution -> classic 2D) ---------- */
  let qLevel = 0, qSlow = 0, qLast = 0, qStart = 0;
  function adaptQuality(ts) {
    if (!qStart) qStart = ts;
    if (!qLast) { qLast = ts; return; }
    const ft = ts - qLast; qLast = ts;
    if (!game.mode3d || !game.t3 || ts - qStart < 3000 || game.paused || document.hidden) { qSlow = 0; return; }
    // count frames slower than ~28 fps; ignore one-off hitches
    qSlow = ft > 36 ? qSlow + 1 : Math.max(0, qSlow - 2);
    if (qSlow < 45) return;
    qSlow = 0; qStart = ts; // wait another 3 s before the next step
    qLevel++;
    if (qLevel === 1) { game.t3.sun.castShadow = false; game.t3.usePost = false; document.body.classList.add('lite'); }
    else if (qLevel === 2) { dprCap = 1; resizeCanvas(); }
    else if (qLevel === 3) { set3D(false); showToast('畫面偵測到卡頓，已自動切換為 2D 模式（可按右上角 3D 切回）'); }
  }

  /* ---------- Main 60/120fps Loop ---------- */
  let lastTS = 0;
  function frame(ts) {
    if (!lastTS) lastTS = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTS) / 1000));
    lastTS = ts;

    if (appMode === 'garden') {
      try { garden.update(dt); garden.render(); } catch (e) { console.error('garden error', e); }
      requestAnimationFrame(frame);
      return;
    }
    try {
      padKeepAlive();
      game.update(dt);
      syncDOM();
      adaptQuality(ts);
    } catch (e) { console.error('update error', e); }   // never let one bad frame stop the game loop for good

    // Render world in Y-UP 960x540 space scaled cleanly by dpr
    try {
      if (game.mode3d && game.t3) {
        game.draw3D(ctx);
      } else {
        game.apply2DView(ctx, canvas, dpr, view.portrait);
        game.draw(ctx);
      }
    } catch (e) { console.error('draw error', e); }
    // Ending snapshot: composite the WebGL canvas + the 2D canvas right after drawing (the GL buffer is only valid now)
    if (game.snapReq) {
      game.snapReq = false;
      try {
        const sc = document.createElement('canvas');
        sc.width = canvas.width; sc.height = canvas.height;
        const sx = sc.getContext('2d');
        if (game.mode3d && game.t3) sx.drawImage(glCanvas, 0, 0, sc.width, sc.height);
        sx.drawImage(canvas, 0, 0);
        game.endingSnap = sc.toDataURL('image/jpeg', 0.88);
      } catch (e) { game.endingSnap = null; }
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
