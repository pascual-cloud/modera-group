/* Modera Group - autoplay clock (no dependencies).
   One clock drives the hero: progress runs 0 to 1 by itself, and the DOM and the 3D scene both render from it.
     var c = ObraTimeline.create({ durationMs: 10000, stages: [0, 0.14, ...], delayMs: 800 });
     c.onProgress(function (p) { ... }); c.onEnd(function () { ... }); c.play();
   Defaults for durationMs and delayMs come from window.MODERA (TIMELINE_MS, AUTOPLAY_DELAY_MS in js/config.js).

   Rules:
   - Progress advances linearly in real time (requestAnimationFrame), at most 50 ms per frame, so a stalled frame
     (shader compile, tab switch) never makes the animation jump.
   - seek(p) and seekStage(i) tween from the current progress to the target over 600 ms with an ease-out
     (outQuad), then keep playing if the clock was playing. A seek on a paused clock stays paused at the target.
   - The first play() waits delayMs before progress moves; a seek drops any delay still pending, so a rail click
     in the first moments answers at once. pause() and play() continue from the same progress.
   - onVisible(false) (hero off screen) and a hidden tab (visibilitychange) freeze the clock without changing
     whether it was playing, so becoming visible again resumes only a clock that was playing.
   - onEnd fires once per run, when progress reaches 1 while playing; the clock then stops (playing() is false).
     replay() jumps to 0 at once and plays. play() on a clock that sits at 1 does the same.
   - playing() is the intent: it stays true while the clock waits for the tab or the hero to be visible. */
(function () {
  'use strict';

  var MAX_FRAME_MS = 50;
  var SEEK_MS = 600;

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function outQuad(t) { return 1 - (1 - t) * (1 - t); }

  function create(opts) {
    opts = opts || {};
    var cfg = window.MODERA || {};
    var durationMs = opts.durationMs > 0 ? opts.durationMs : (cfg.TIMELINE_MS > 0 ? cfg.TIMELINE_MS : 10000);
    var delayMs = typeof opts.delayMs === 'number' && opts.delayMs >= 0
      ? opts.delayMs
      : (typeof cfg.AUTOPLAY_DELAY_MS === 'number' ? cfg.AUTOPLAY_DELAY_MS : 0);
    var stages = Array.isArray(opts.stages) ? opts.stages : [];

    var p = 0;                      // progress, 0..1
    var wantPlay = false;           // the clock was told to play and has not ended or been paused
    var ended = false;              // onEnd already fired for this run
    var inView = true;              // set by onVisible (hero on screen)
    var tabVisible = !document.hidden;
    var delayLeft = delayMs;        // start delay still to wait, consumed once
    var tween = null;               // { from, to, t } while a seek is moving
    var raf = 0;
    var last = null;                // timestamp of the previous frame; null after a stop, so the first frame adds 0
    var progressFns = [];
    var endFns = [];

    function running() { return inView && tabVisible && (wantPlay || tween !== null); }

    // Starts or stops the frame loop to match the state. Call after every state change.
    function sync() {
      if (running()) {
        if (!raf) raf = requestAnimationFrame(tick);
      } else {
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        last = null;
      }
    }

    function emit(list, arg) {
      list.slice().forEach(function (fn) {
        try { fn(arg); } catch (e) { if (window.console) console.error(e); }
      });
    }

    function setProgress(v) {
      v = clamp01(v);
      if (v === p) return;
      p = v;
      if (p < 1) ended = false;
      emit(progressFns, p);
    }

    function checkEnd() {
      if (p >= 1 && wantPlay && !tween && !ended) {
        ended = true;
        wantPlay = false;
        emit(endFns);
      }
    }

    function tick(now) {
      raf = 0;
      if (!running()) { last = null; return; }
      var dt = last === null ? 0 : Math.max(0, now - last);
      last = now;
      if (tween) {
        tween.t += dt;
        if (tween.t >= SEEK_MS) {
          // clear the tween first, so a seek issued by an onProgress subscriber for this last step is kept
          var to = tween.to;
          tween = null;
          setProgress(to);
        } else {
          setProgress(tween.from + (tween.to - tween.from) * outQuad(tween.t / SEEK_MS));
        }
      } else if (wantPlay) {
        if (delayLeft > 0) delayLeft -= dt;
        else setProgress(p + Math.min(dt, MAX_FRAME_MS) / durationMs);
      }
      checkEnd();
      sync();
    }

    function replay() {
      tween = null;
      delayLeft = 0;
      ended = false;
      wantPlay = true;
      setProgress(0);
      sync();
    }

    function play() {
      if (p >= 1 && !tween) { replay(); return; }
      wantPlay = true;
      sync();
    }

    function pause() {
      wantPlay = false;
      sync();
    }

    function seek(v) {
      v = Number(v);
      if (v !== v) return; // NaN
      v = clamp01(v);
      delayLeft = 0; // a seek answers at once: any start delay still pending is dropped
      tween = v === p ? null : { from: p, to: v, t: 0 };
      sync();
    }

    function seekStage(i) {
      if (typeof stages[i] === 'number') seek(stages[i]);
    }

    function onVisible(visible) {
      inView = !!visible;
      sync();
    }

    function subscribe(list, fn) {
      if (typeof fn !== 'function') return function () {};
      list.push(fn);
      return function () {
        var at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    }

    document.addEventListener('visibilitychange', function () {
      tabVisible = !document.hidden;
      sync();
    });

    return {
      play: play,
      pause: pause,
      replay: replay,
      seek: seek,
      seekStage: seekStage,
      progress: function () { return p; },
      playing: function () { return wantPlay; },
      onProgress: function (fn) { return subscribe(progressFns, fn); },
      onEnd: function (fn) { return subscribe(endFns, fn); },
      onVisible: onVisible
    };
  }

  window.ObraTimeline = { create: create };
})();
