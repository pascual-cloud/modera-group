/* Modera Group · hero (no dependencies besides js/timeline.js)
   The build plays by itself. One clock (window.ObraTimeline) drives the stage rail, the end controls and the 3D
   scene (js/scene.js draws a frame with window.obraScene.render(progress, px, py, orbitDeg, now)).
   Nothing listens to scroll: the hero is a normal section that scrolls away. The clock waits while the hero is
   fully off screen, so a visitor who lands lower on the page still gets the build when they come back up.

   Exposes window.obraHero = { progress(), seekStage(i), replay(), showPhoto(bool), orbit(deg) }.
   Fires obra:stage (detail.index) when the stage changes and obra:end when a play reaches the end.
   Tests set window.__noAutoplay = true: the clock is built but waits until something moves it.
   Reduced motion: html.static-hero, the real photo and a static list carry the hero; no clock, no canvas.
   When 3D will not run (obra:fallback from js/scene.js, at start or mid-play) the build still plays, as a photo
   timelapse (js/fallback.js) on the same clock, rail and end controls: see "3D will not run" below.
   Both pictures carry a small tag on themselves (#hero-stack-tag, #hero-photo-tag): the timelapse's reads
   "Recreación" while a recreated frame shows and "Foto real" once the real photo alone is on screen; the real photo's
   reads "Foto real". The honesty line under the rail says the same, but on a short phone it falls below the fold. */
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
  var stackEl = document.getElementById('hero-stack');
  // The honesty tags on the pictures (css/site.css .shot-tag): the timelapse's frames 1 to 4 are recreations
  var stackTag = document.getElementById('hero-stack-tag');
  var photoTag = document.getElementById('hero-photo-tag');
  var TAG = { recreated: 'Recreación', real: 'Foto real' };

  var mode = '3d';      // '3d', 'stack' (the photo timelapse) or 'static' (the hero ends as under reduced motion)
  var stack = null;     // the timelapse's controller (js/fallback.js) once mode is 'stack'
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
    hero.classList.toggle('can-orbit', mode === '3d' && p >= ORBIT_FROM);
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
    on = !!on && mode === '3d'; // the timelapse already ends on the real photo
    if (on === photoOn) return;
    photoOn = on;
    if (on) placePhoto();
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
    if (stack) stack.rewind(); // the finished photo fades out over the lot instead of cutting to it
    clock.replay();
  }

  /* Frame loop: renders only while something changes (the clock, the pointer, the orbit, the intro, a resize) */
  var raf = 0;
  var lastFrame = 0;
  var busyUntil = 0;
  var dirty = true;
  var firstRender = 0;

  function wake(ms) {
    if (mode === 'static') return;
    busyUntil = Math.max(busyUntil, performance.now() + (ms || 0));
    dirty = true;
    if (!raf) raf = window.requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (mode === 'stack') {
      // the timelapse: a fade it started (the finished photo leaving) asks for frames of its own
      var more = drawStack(now);
      if (more || now < busyUntil) raf = window.requestAnimationFrame(frame);
      return;
    }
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
    if (mode !== '3d' || clock.progress() < ORBIT_FROM || photoOn || onText(e)) return;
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
    if (e.pointerType !== 'mouse' || mode !== '3d') return;
    var r = hero.getBoundingClientRect();
    pointer.tx = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    pointer.ty = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    wake(0);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    hero.addEventListener(ev, function () {
      orbit.dragging = false;
      if (ev === 'pointerleave' && mode === '3d') { pointer.tx = 0; pointer.ty = 0; wake(0); }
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
  window.addEventListener('resize', function () { wake(250); if (photoOn) placePhoto(); });

  /* Start: 800 ms (AUTOPLAY_DELAY_MS) after the scene is ready, the build plays by itself */
  function onReady() {
    if (ready || mode !== '3d') return;
    ready = true;
    wake(0);
    if (window.__noAutoplay !== true) clock.play();
  }
  document.addEventListener('obra:ready', onReady);
  if (window.obraScene) onReady();

  /* 3D will not run (obra:fallback; window.obraGate.reason says why). No 3D frame is drawn again; the photo
     timelapse (js/fallback.js) takes the canvas's place on the same clock, rail and end controls, without the orbit
     and without "Ver la obra real" (the timelapse ends on the real photo).
     - Known before the play (forced, no WebGL, weak device, the start timed out or failed): the finished photo shows
       until the five frames are decoded (4 s cap), then the clock starts, as it would have on obra:ready.
     - Mid-play ('slow'): the clock pauses where it is and the 3D's last frame stays on the canvas (js/scene.js);
       once the frames are in (4 s cap) the stack shows that moment at full opacity at once, over it, and the clock
       goes on from there. There is never a frame with neither the 3D nor a photo.
     Once the photos have been painted over it, the canvas fades out and the scene gives its GPU memory back
     (window.obraScene.release). On phones the frames sit between the copy and the bottom panel, where the 3D house
     stands (placeStack); the hero's size and the copy never move. Without js/fallback.js or a single frame that
     loads, the static hero. */
  var narrowMq = window.matchMedia((window.MODERA && window.MODERA.NARROW_MEDIA) || '(max-width: 900px)');
  var copyEl = hero.querySelector('.hero__copy');
  var STACK_GAP_TOP = 12;    // between the copy's last line and the picture
  var STACK_GAP_BOTTOM = 10; // between the picture and the stage caption or the end controls
  var CANVAS_FADE_MS = 350;  // css/site.css .hero.is-photos .hero__canvas

  function releaseScene() {
    var s = window.obraScene;
    if (s && typeof s.release === 'function') s.release();
  }

  function toStatic() {
    if (mode === 'static') return;
    mode = 'static';
    clock.pause();
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
    hero.classList.remove('is-stack', 'is-photos');
    root.classList.add('static-hero');
    releaseScene();
  }

  // The photos are on: after two frames they have been painted over the canvas; then it fades out and is let go
  function photosOn() {
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (mode !== 'stack') return;
        hero.classList.add('is-photos');
        window.setTimeout(releaseScene, CANVAS_FADE_MS + 50);
      });
    });
  }

  // Narrow layout: the box from under the copy to the highest of the end controls and the six stage captions, which
  // all stand on the rail. A caption is laid out only while its stage is on, so each is switched on for one read
  // (inside this task: nothing is painted). Offsets ignore the intro's transforms.
  function placeStack() {
    if (mode !== 'stack') return;
    if (!narrowMq.matches) { stackEl.style.top = ''; stackEl.style.bottom = ''; placeTag(stackTag); return; }
    var track = finalEl.offsetParent;
    if (!track) return;
    var top = copyEl.offsetTop + copyEl.offsetHeight + STACK_GAP_TOP;
    var panelTop = finalEl.offsetTop;
    items.forEach(function (li) {
      var txt = li.querySelector('.rail__txt');
      var on = li.classList.contains('is-on');
      if (!on) li.classList.add('is-on');
      panelTop = Math.min(panelTop, txt.offsetTop);
      if (!on) li.classList.remove('is-on');
    });
    var bottom = Math.max(track.offsetTop + panelTop - STACK_GAP_BOTTOM, top + 1);
    var gapTop = Math.round(top), gapBottom = Math.round(hero.offsetHeight - bottom);
    stackEl.style.top = gapTop + 'px';
    stackEl.style.bottom = gapBottom + 'px';
    placeTag(stackTag, gapTop, hero.offsetHeight - gapBottom, 0.5);
  }

  // Narrow layout, "Ver la obra real": the whole photo where the 3D house stands, between the copy and the end
  // controls, as the timelapse sits; the photo's padding (its own dark background) covers the rest of the 3D. It
  // keeps that place while it fades out. Wide, it covers the hero under the scrims (css/site.css).
  function placePhoto() {
    var track = finalEl.offsetParent;
    if (!narrowMq || !narrowMq.matches || !track) { photo.style.paddingTop = ''; photo.style.paddingBottom = ''; placeTag(photoTag); return; }
    var top = copyEl.offsetTop + copyEl.offsetHeight + STACK_GAP_TOP;
    var bottom = Math.max(track.offsetTop + finalEl.offsetTop - STACK_GAP_BOTTOM, top + 1);
    var padTop = Math.round(top), padBottom = Math.round(hero.offsetHeight - bottom);
    photo.style.paddingTop = padTop + 'px';
    photo.style.paddingBottom = padBottom + 'px';
    placeTag(photoTag, padTop, hero.offsetHeight - padBottom, PHOTO_POS_Y);
  }

  // Narrow layout: a tag goes flush into the top-left corner of the picture an image draws with object-fit: contain
  // between top and bottom across the hero (posY: the image's object-position from the top), the corner that shows
  // sky in all five frames. The timelapse's push-in only makes the picture larger around it. Wide (no arguments):
  // css/site.css places it, top right under the bar.
  var PICTURE_ASPECT = 1600 / 863; // the five frames and the real photo share it (index.html width and height)
  var PHOTO_POS_Y = 0.55;          // css/site.css .hero__photo object-position on phones
  function placeTag(tag, top, bottom, posY) {
    if (!tag) return;
    if (top === undefined) { tag.style.left = ''; tag.style.top = ''; return; }
    var W = hero.offsetWidth, H = Math.max(bottom - top, 1);
    var w = Math.min(W, H * PICTURE_ASPECT), h = w / PICTURE_ASPECT;
    tag.style.left = ((W - w) / 2).toFixed(2) + 'px'; // exact: the picture itself sits on a fraction of a pixel
    tag.style.top = (top + (H - h) * posY).toFixed(2) + 'px';
  }

  // The timelapse at the clock's progress, and its tag in the same frame: "Foto real" only while the real photo
  // alone is on screen
  function drawStack(now) {
    var more = stack.render(clock.progress(), now);
    var words = stack.real() ? TAG.real : TAG.recreated;
    if (stackTag && stackTag.textContent !== words) stackTag.textContent = words;
    return more;
  }

  function toStack() {
    if (mode !== '3d') return;
    if (!stackEl || !window.ObraFallback) { toStatic(); return; }
    var atStart = clock.progress() === 0;
    var resume = clock.playing();
    mode = 'stack';
    clock.pause();
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
    showPhoto(false);
    orbit.dragging = false; orbit.t = 0; orbit.cur = 0;
    pointer.x = pointer.tx = 0; pointer.y = pointer.ty = 0;
    hero.classList.remove('can-orbit');
    hero.classList.add('is-stack');
    placeStack();
    if ('ResizeObserver' in window) new ResizeObserver(placeStack).observe(copyEl);
    window.addEventListener('resize', placeStack);
    if (narrowMq.addEventListener) narrowMq.addEventListener('change', placeStack);

    stack = window.ObraFallback.create(stackEl);
    stack.begin({
      cover: atStart,
      onShow: function () {
        // drawn before it shows; mid-play it shows at once over the 3D's last frame (at the start it fades in, as
        // the rest of the hero does, over a canvas that never drew). Its tag shows with it.
        drawStack(performance.now());
        if (!atStart) stackEl.classList.add('is-cut');
        stackEl.classList.add('is-on');
        if (stackTag) stackTag.classList.add('is-on');
        wake(0);
        photosOn();
      },
      onReady: function () {
        wake(0);
        if (atStart ? window.__noAutoplay !== true : resume) clock.play();
      },
      onFail: toStatic
    });
  }
  document.addEventListener('obra:fallback', toStack);

  applyDom(clock.progress());

  window.obraHero = {
    progress: function () { return mode === 'static' ? 1 : clock.progress(); },
    seekStage: seekStage,
    replay: replay,
    showPhoto: showPhoto,
    orbit: function (deg) {
      if (mode !== '3d') return 0;
      if (typeof deg === 'number' && deg === deg) {
        orbit.t = clamp(deg, -20, 20); orbit.dragged = true; orbitHint.classList.add('is-done'); wake(0);
      }
      return orbit.cur;
    }
  };
})();
