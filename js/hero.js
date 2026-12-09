/* Modera Group · hero (no dependencies besides js/timeline.js)
   The build plays by itself. One clock (window.ObraTimeline) drives the stage rail, the end controls and the 3D
   scene (js/scene.js draws a frame with window.obraScene.render(progress, px, py, orbitDeg, now)).
   Nothing listens to scroll: the hero is a normal section that scrolls away. The clock waits while the hero is
   fully off screen, so a visitor who lands lower on the page still gets the build when they come back up.

   Exposes window.obraHero = { progress(), seekStage(i), replay(), showPhoto(bool), orbit(deg) }.
   Fires obra:stage (detail.index) when the stage changes and obra:end when a play reaches the end.
   Tests set window.__noAutoplay = true: the clock is built but waits until something moves it.
   Reduced motion: html.static-hero, the real photo and a static list carry the hero; no clock, no canvas.
   When 3D will not run (obra:fallback from js/scene.js, at start or mid-play) the hero ends the same way. */
(function () {
  'use strict';

  var root = document.documentElement;
  var hero = document.getElementById('inicio');
  if (!hero) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) root.classList.add('static-hero');

  function noop() {}
  if (!window.ObraTimeline) root.classList.add('static-hero'); // no clock: the static photo and list, never a frozen canvas
  if (root.classList.contains('static-hero')) {
    window.obraHero = { progress: function () { return 1; }, seekStage: noop, replay: noop, showPhoto: noop, orbit: function () { return 0; } };
    return;
  }

  var STAGES = [0, 0.14, 0.32, 0.50, 0.68, 0.83];
  var LAST = STAGES.length - 1;
  var ORBIT_FROM = 0.88; // drag to orbit and the "Gire la casa" hint
  var FINAL_FROM = 0.95; // the end controls
  var INTRO_MS = 1200;   // the scene's survey grid draws itself in over its first 900 ms of frames

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  var clock = window.ObraTimeline.create({ stages: STAGES });
  var photo = document.getElementById('hero-photo');
  var items = Array.prototype.slice.call(document.querySelectorAll('#rail li'));
  var buttons = items.map(function (li) { return li.querySelector('button'); });
  var finalEl = document.getElementById('hero-final');
  var realBtn = document.getElementById('hero-real');
  var replayBtn = document.getElementById('hero-replay');
  var orbitHint = document.getElementById('hero-orbit');

  var stageIdx = -1;
  var fills = [];
  var finalOn = false;
  var photoOn = false;
  var inView = true;
  var ready = false;
  var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  var orbit = { cur: 0, t: 0, dragging: false, dragged: false, lastX: 0, pid: null };

  function stageOf(p) {
    var idx = 0;
    for (var i = 0; i < STAGES.length; i++) if (p >= STAGES[i]) idx = i;
    return idx;
  }

  /* DOM from progress: the rail fill and current stage, the orbit window, the end controls */
  function applyDom(p) {
    if (p > 0) hero.classList.add('is-on');
    hero.classList.toggle('can-orbit', p >= ORBIT_FROM);
    if (p < ORBIT_FROM) orbit.t = 0;

    items.forEach(function (li, i) {
      var a = STAGES[i], b = i < LAST ? STAGES[i + 1] : 1;
      var f = Math.round(clamp((p - a) / (b - a), 0, 1) * 1000) / 1000;
      if (f !== fills[i]) { fills[i] = f; li.style.setProperty('--f', String(f)); }
    });

    var idx = stageOf(p);
    if (idx !== stageIdx) {
      stageIdx = idx;
      items.forEach(function (li, i) {
        li.classList.toggle('is-on', i === idx);
        li.classList.toggle('is-done', i < idx);
        if (i === idx) buttons[i].setAttribute('aria-current', 'step');
        else buttons[i].removeAttribute('aria-current');
      });
      document.dispatchEvent(new CustomEvent('obra:stage', { detail: { index: idx } }));
    }

    setFinal(p >= FINAL_FROM);
  }

  function setFinal(on) {
    if (on === finalOn) return;
    finalOn = on;
    hero.classList.toggle('is-final', on);
    if (!on) {
      showPhoto(false);
      // the end controls hide (visibility: hidden); keep keyboard focus on the rail instead of losing it
      if (finalEl.contains(document.activeElement)) buttons[stageIdx].focus({ preventScroll: true });
    }
  }

  function showPhoto(on) {
    on = !!on;
    if (on === photoOn) return;
    photoOn = on;
    hero.classList.toggle('photo-on', on);
    photo.setAttribute('aria-hidden', on ? 'false' : 'true');
    realBtn.textContent = on ? 'Volver al 3D' : 'Ver la obra real';
    if (!on) wake(0);
  }

  /* The last rail item is the finished house, so it goes to the end of the play, not to the start of stage 6 */
  function seekStage(i) {
    i = clamp(Math.round(Number(i)) || 0, 0, LAST);
    showPhoto(false);
    if (i === LAST) clock.seek(1);
    else clock.seekStage(i);
  }

  function replay() {
    showPhoto(false);
    orbit.t = 0;
    clock.replay();
  }

  /* Frame loop: renders only while something changes (the clock, the pointer, the orbit, the intro, a resize) */
  var raf = 0;
  var lastFrame = 0;
  var busyUntil = 0;
  var dirty = true;
  var firstRender = 0;

  function wake(ms) {
    if (fellBack) return;
    busyUntil = Math.max(busyUntil, performance.now() + (ms || 0));
    dirty = true;
    if (!raf) raf = window.requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    var dt = lastFrame ? Math.min(now - lastFrame, 50) : 16.7;
    lastFrame = now;
    var kp = 1 - Math.pow(0.94, dt / 16.7);
    var ko = 1 - Math.pow(0.9, dt / 16.7);
    pointer.x += (pointer.tx - pointer.x) * kp;
    pointer.y += (pointer.ty - pointer.y) * kp;
    orbit.cur += (orbit.t - orbit.cur) * ko;
    var moving = Math.abs(pointer.tx - pointer.x) > 0.001 || Math.abs(pointer.ty - pointer.y) > 0.001 || Math.abs(orbit.t - orbit.cur) > 0.02;
    if (!moving) { pointer.x = pointer.tx; pointer.y = pointer.ty; orbit.cur = orbit.t; }

    var scene = window.obraScene;
    if (scene && inView && !photoOn && (dirty || moving || now < busyUntil)) {
      // the scene starts its intro (the survey grid drawing in) on its first frame: keep drawing until it is done,
      // also when that first frame comes late because the visitor landed lower on the page
      if (!firstRender) { firstRender = now; busyUntil = Math.max(busyUntil, now + INTRO_MS); }
      scene.render(clock.progress(), pointer.x, pointer.y, orbit.cur, now);
      dirty = false;
    }
    if (moving || now < busyUntil) raf = window.requestAnimationFrame(frame);
    else lastFrame = 0;
  }

  clock.onProgress(function (p) { applyDom(p); wake(220); });
  clock.onEnd(function () { document.dispatchEvent(new CustomEvent('obra:end')); });

  /* Rail and end controls */
  buttons.forEach(function (b, i) { b.addEventListener('click', function () { seekStage(i); }); });
  realBtn.addEventListener('click', function () { showPhoto(!photoOn); });
  replayBtn.addEventListener('click', replay);

  /* Mouse parallax, and drag to orbit the finished house (from ORBIT_FROM); a vertical swipe still scrolls */
  function onText(e) { return !!(e.target.closest && e.target.closest('a, button, .hero__copy, .rail, .hero__note, .hero__final')); }
  hero.addEventListener('pointerdown', function (e) {
    if (clock.progress() < ORBIT_FROM || photoOn || onText(e)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    orbit.dragging = true; orbit.lastX = e.clientX; orbit.pid = e.pointerId;
  });
  hero.addEventListener('pointermove', function (e) {
    if (orbit.dragging && e.pointerId === orbit.pid) {
      var dx = e.clientX - orbit.lastX;
      orbit.lastX = e.clientX;
      orbit.t = clamp(orbit.t + dx * 0.16, -20, 20);
      if (!orbit.dragged && Math.abs(orbit.t) > 1.5) { orbit.dragged = true; orbitHint.classList.add('is-done'); }
      wake(0);
      return;
    }
    if (e.pointerType !== 'mouse') return;
    var r = hero.getBoundingClientRect();
    pointer.tx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    pointer.ty = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    wake(0);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    hero.addEventListener(ev, function () {
      orbit.dragging = false;
      if (ev === 'pointerleave') { pointer.tx = 0; pointer.ty = 0; wake(0); }
    });
  });

  /* The clock waits while the hero is fully off screen; tab visibility is handled by the clock itself */
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      inView = entries[entries.length - 1].isIntersecting;
      clock.onVisible(inView);
      if (inView) wake(0);
    }, { threshold: 0 }).observe(hero);
  }
  window.addEventListener('resize', function () { wake(250); });

  /* Start: 800 ms (AUTOPLAY_DELAY_MS) after the scene is ready, the build plays by itself */
  function onReady() {
    if (ready || fellBack) return;
    ready = true;
    wake(0);
    if (window.__noAutoplay !== true) clock.play();
  }
  document.addEventListener('obra:ready', onReady);
  if (window.obraScene) onReady();

  /* 3D will not run (window.obraGate.reason says why): the clock stops, no frame is drawn again, and the static
     hero (the real photo and the stage list) takes the place of the canvas and the rail, as under reduced motion */
  var fellBack = false;
  function toStatic() {
    if (fellBack) return;
    fellBack = true;
    clock.pause();
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
    root.classList.add('static-hero');
  }
  document.addEventListener('obra:fallback', toStatic);

  applyDom(clock.progress());

  window.obraHero = {
    progress: function () { return fellBack ? 1 : clock.progress(); },
    seekStage: seekStage,
    replay: replay,
    showPhoto: showPhoto,
    orbit: function (deg) {
      if (typeof deg === 'number' && deg === deg) {
        orbit.t = clamp(deg, -20, 20); orbit.dragged = true; orbitHint.classList.add('is-done'); wake(0);
      }
      return orbit.cur;
    }
  };
})();
