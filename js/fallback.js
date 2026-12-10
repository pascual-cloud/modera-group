/* Modera Group · photo timelapse (no dependencies)
   When the hero's 3D will not run (obra:fallback from js/scene.js), js/hero.js hands the hero to this: five frames of
   one shot, from the bare lot to the finished house, crossfading on the hero's own clock (js/timeline.js), so the
   rail and the end controls work as they do over the 3D. Reduced motion never gets here (the static hero).

   The frames are the img[data-stage="1".."5"] of #hero-stack (index.html), loaded with the page, the finished photo
   first so it paints first. They stack by stage, 5 on top: the frame that comes in always fades in over one that is
   fully on, so the picture never shows through to the page.

   Progress to opacity: the photos follow the rail. Frame k owns the play from the start of rail stage k (SHARE_AT,
   the rail's 0, 0.14, 0.32, 0.50, 0.68) to the start of the next; frame 5, the finished house, owns stages 5 and 6
   (0.68 to the end). The next frame fades in, linearly on the clock, over the last 25% of each share, so it is fully
   on exactly where its stage starts and a rail tap shows its own stage's frame. The whole stack pushes in from scale
   1.00 to 1.06 across the play. Only opacity and transform are written.

   Loading: begin() decodes the five (img.decode(), 4 s cap). A frame that fails, or is not decoded by the cap, is
   left out of the play: its share goes to the frame before it (to the one after, for the first), so there is never a
   blank frame. One that arrives after the cap joins at the next rewind(). With opts.cover (the hero had not started),
   the finished photo alone shows until all five are decoded and stays until the clock first moves; then it fades out
   over the lot. Without it (3D stopped mid-play: its last frame stays on the canvas, js/scene.js), the stack shows
   once the frames are in (or at the cap), at the current progress.

   window.ObraFallback.create(el) returns the controller and makes it window.obraFallback:
     ready         true once the five are decoded or the cap has passed
     begin(opts)   starts decoding; opts.cover, opts.onShow() (something to show), opts.onReady(), opts.onFail()
                   (not one frame can be drawn)
     render(p, t)  draws progress p at time t (performance.now()); true while a fade still needs frames
     rewind()      before a replay: late frames join, and the frame on screen fades out over the start
     opacities()   the opacity each frame (stage 1 to 5) is set to on screen
     real()        true while the picture is the real photo alone: frame 5 fully on, nothing over it (frames 1 to 4
                   are recreations; js/hero.js tags the picture with it) */
(function () {
  'use strict';

  var N = 5;
  var SHARE_AT = [0, 0.14, 0.32, 0.50, 0.68]; // where each frame's share starts: its rail stage (js/hero.js STAGES)
  var FADE = 0.25;      // the next frame fades in over the last quarter of each share
  var PUSH = 0.06;      // scale 1.00 to 1.06 across the play
  var CAP_MS = 4000;    // decode budget
  var VEIL_MS = 600;    // a frame that leaves at once (the finished photo at the start, the end on a replay)

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function outQuad(t) { return 1 - (1 - t) * (1 - t); }
  function round3(v) { return Math.round(v * 1000) / 1000; }

  // Resolves once the frame can be drawn; rejects when it cannot (failed, or no source)
  function decodeFrame(img) {
    if (!img) return Promise.reject(new Error('missing frame'));
    var loaded = function () { return img.complete && img.naturalWidth > 0; };
    if (typeof img.decode === 'function') {
      // decode() also rejects when the browser swaps the srcset candidate mid-decode: a loaded frame still counts
      return img.decode().catch(function (e) { if (!loaded()) throw e; });
    }
    return new Promise(function (resolve, reject) {
      if (img.complete) { if (loaded()) resolve(); else reject(new Error('failed')); return; }
      img.addEventListener('load', function () { resolve(); }, { once: true });
      img.addEventListener('error', function () { reject(new Error('failed')); }, { once: true });
    });
  }

  function create(el) {
    var imgs = [];
    Array.prototype.forEach.call(el.querySelectorAll('img[data-stage]'), function (img) {
      var i = Number(img.getAttribute('data-stage')) - 1;
      if (i >= 0 && i < N) imgs[i] = img;
    });

    var result = [];       // per frame: 'wait', 'ok' or 'bad'
    var out = [];          // per frame: left out of this play (still loading when the cap passed)
    for (var k = 0; k < N; k++) { result[k] = imgs[k] ? 'wait' : 'bad'; out[k] = false; }
    var owners = [];       // per share: the frame that shows it
    var held = false;      // the finished photo covers the start until the clock moves
    var veil = null;       // { i, t0 }: frame i on top, fading out
    var veilFrom = -1;     // after a remap: the frame that was on screen, to fade out if the picture changed
    var shown = [0, 0, 0, 0, 1];  // as css/site.css starts them
    var zs = [0, 0, 0, 0, 0];
    var scale = -1;
    var first = true;
    var isReal = false;    // the real photo alone on screen, as of the last render

    var api = {
      ready: false, begin: begin, render: render, rewind: rewind,
      opacities: function () { return shown.slice(); },
      real: function () { return isReal; }
    };
    window.obraFallback = api;

    function usable() {
      var u = [];
      for (var i = 0; i < N; i++) if (result[i] === 'ok' && !out[i]) u.push(i);
      return u;
    }

    // The frame that gives the most to the picture: from the top layer down, the first at half or more
    function onTop(o, vi) {
      if (vi >= 0 && o[vi] >= 0.5) return vi;
      for (var i = N - 1; i >= 0; i--) if (o[i] >= 0.5) return i;
      return -1;
    }

    function remap() {
      var u = usable();
      veilFrom = first ? -1 : onTop(shown, veil ? veil.i : -1);
      owners = SHARE_AT.map(function (at, j) {
        var o = -1;
        u.forEach(function (i) { if (i <= j) o = i; });
        return o >= 0 ? o : u[0];
      });
    }

    function base(p) {
      var o = [0, 0, 0, 0, 0];
      var u = usable();
      // the cover: the finished photo, or the latest frame that can be drawn once it is known to have failed or to be
      // left out of the play
      if (held || !u.length) {
        var c = N - 1;
        if (u.length && u.indexOf(N - 1) < 0 && (api.ready || result[N - 1] === 'bad')) c = u[u.length - 1];
        o[c] = 1;
        return o;
      }
      var j = 0;
      for (var s = 0; s < N; s++) if (p >= SHARE_AT[s]) j = s;
      var end = j < N - 1 ? SHARE_AT[j + 1] : 1;
      var local = (p - SHARE_AT[j]) / (end - SHARE_AT[j]);
      var cur = owners[j], next = j < N - 1 ? owners[j + 1] : cur;
      o[cur] = 1;
      if (next !== cur && local > 1 - FADE) o[next] = round3(clamp01((local - (1 - FADE)) / FADE));
      return o;
    }

    function render(p, now) {
      p = clamp01(Number(p) || 0);
      now = now || performance.now();
      if (held && api.ready && p > 0) {
        held = false;
        veil = { i: onTop(shown, -1), t0: now };
      }
      var o = base(p);
      if (veilFrom >= 0) {
        if (onTop(o, -1) !== veilFrom) veil = { i: veilFrom, t0: now };
        veilFrom = -1;
      }
      var vi = -1;
      if (veil) {
        var t = (now - veil.t0) / VEIL_MS;
        if (t >= 1 || veil.i < 0) veil = null;
        else { vi = veil.i; o[vi] = Math.max(o[vi], round3(1 - outQuad(t))); }
      }
      // frame 5 is the top layer, so fully on it hides every frame under it; only a veil can lie over it
      isReal = o[N - 1] >= 1 && (vi < 0 || vi === N - 1);
      for (var i = 0; i < N; i++) {
        var img = imgs[i];
        if (!img) continue;
        var z = i === vi ? N + 1 : i + 1;
        if (first || o[i] !== shown[i]) {
          img.style.opacity = String(o[i]);
          img.style.visibility = o[i] > 0 ? '' : 'hidden';
          shown[i] = o[i];
        }
        if (z !== zs[i]) { img.style.zIndex = String(z); zs[i] = z; }
      }
      var sc = round3(1 + PUSH * p);
      if (sc !== scale) { el.style.transform = 'scale(' + sc + ')'; scale = sc; }
      first = false;
      return !!veil;
    }

    function rewind() {
      if (!api.ready) return;
      for (var i = 0; i < N; i++) if (result[i] === 'ok') out[i] = false;
      remap();
    }

    function begin(opts) {
      opts = opts || {};
      held = !!opts.cover;
      var done = false, showed = false;
      var deadline = Date.now() + CAP_MS;
      var timer = setTimeout(function () { finish(true); }, CAP_MS);

      function call(fn) { if (typeof fn === 'function') fn(); }
      function settled() { return result.every(function (s) { return s !== 'wait'; }); }
      function show() {
        showed = true;
        remap();
        veilFrom = -1; // the stack was not on screen: nothing to fade out
        call(opts.onShow);
      }
      function finish(capped) {
        if (done) return;
        if (!usable().length) {
          if (settled()) { done = true; clearTimeout(timer); call(opts.onFail); }
          return; // past the cap with nothing to draw yet: the first frame that arrives starts the play
        }
        done = true;
        clearTimeout(timer);
        if (capped) for (var i = 0; i < N; i++) if (result[i] === 'wait') out[i] = true;
        if (showed) remap(); else show();
        api.ready = true;
        call(opts.onReady);
      }

      imgs.forEach(function (img, i) {
        decodeFrame(img).then(function () { return 'ok'; }, function () { return 'bad'; }).then(function (s) {
          result[i] = s;
          if (done) return; // a frame left out by the cap joins at the next rewind()
          if (settled()) { finish(false); return; }
          // at the start: the finished photo has settled and something can be drawn, so the cover shows. Mid-play the
          // 3D's last frame holds the picture until finish(), so no stage is shown before its frame is in
          if (held && !showed && result[N - 1] !== 'wait' && usable().length) show();
          if (Date.now() >= deadline) finish(true);
        });
      });
      if (settled()) finish(false);
    }

    return api;
  }

  window.ObraFallback = { create: create };
})();
