/* Modera Group · 3D scenes
   The Rancho Los 3 Alfredos container house building itself in real 3D on the hero's clock (js/hero.js), lit like
   a product shot on a dark warm cyclorama, plus the small 20/40 container model in the spec sheet.
   Three.js r170 as an ES module from jsDelivr (MIT); every shape and texture is made in code.
   Classic script + dynamic import so the page also runs from file://.

   The 3D gate. window.obraGate = { use3D, reason, frameMs } is set before Three.js is asked for:
   - reason 'forced' (window.__forceFallback === true, tests), 'no-webgl', or 'weak-device' (2 cores or fewer and
     the phone layout, window.MODERA.NARROW_MEDIA): 3D is ruled out at start and Three.js is not downloaded;
   - 'timeout': one budget for the 3D start, from the moment Three.js is asked for: it has not arrived within 6 s,
     or the hero is not ready (obra:ready) within 10 s. Nothing that finishes later starts the hero (the spec-sheet
     model is still built when Three.js arrives late);
   - 'error': the import failed, or building or warming up the hero threw;
   - 'slow': once the build plays, the median of its frames over the first 1.2 s of play is over 45 ms (frameMs
     holds that median once measured; one long frame among fast ones does not move it). A gap over 1 s is a stall,
     not a frame, and is left out; three stalls before the 1.2 s add up are 'slow' as well. The hero's 3D stops
     drawing there, its last frame left on the canvas until js/hero.js has the photos over it and calls
     window.obraScene.release();
   - 'ok': 3D runs. use3D is false for every other reason.
   Whenever the hero's 3D will not run, document gets obra:fallback with detail.reason, once; js/hero.js takes the
   hero over from there. A hero that is static by choice (reduced motion, html.static-hero set by js/hero.js before
   this script runs) is not a fallback: nothing is sent, and obraGate still describes the device. */
(function () {
  'use strict';

  var THREE_URL = (window.MODERA && window.MODERA.THREE_URL) || 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
  var NARROW_MEDIA = (window.MODERA && window.MODERA.NARROW_MEDIA) || '(max-width: 900px)';
  var IMPORT_TIMEOUT_MS = 6000, READY_TIMEOUT_MS = 10000, PROBE_MS = 1200, SLOW_FRAME_MS = 45, STALL_MS = 1000, STALL_LIMIT = 3;
  var root = document.documentElement;
  var heroCanvas = document.getElementById('obra-canvas');
  var specCanvas = document.getElementById('spec-canvas');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var heroLive = !!heroCanvas && !root.classList.contains('static-hero');

  function hasWebGL() {
    try { var c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }
    catch (e) { return false; }
  }
  function specOff() { var m = document.getElementById('spec-model'); if (m) m.classList.add('is-off'); }
  var fellBack = false;
  function fallback(reason) {
    if (fellBack) return;
    fellBack = true;
    gate.use3D = false; gate.reason = reason;
    if (heroLive) document.dispatchEvent(new CustomEvent('obra:fallback', { detail: { reason: reason } }));
  }
  function fail(e) { if (window.console) console.error(e); fallback('error'); }

  var startReason = window.__forceFallback === true ? 'forced'
    : !hasWebGL() ? 'no-webgl'
    : navigator.hardwareConcurrency <= 2 && window.matchMedia(NARROW_MEDIA).matches ? 'weak-device'
    : '';
  var gate = window.obraGate = { use3D: true, reason: 'ok', frameMs: null };
  if (startReason) { specOff(); fallback(startReason); return; }

  /* One budget for the whole 3D start, counted from the import's start: Three.js within IMPORT_TIMEOUT_MS, then
     obra:ready within READY_TIMEOUT_MS. Past either, 'timeout', and nothing that finishes later starts the hero. */
  var startedAt = performance.now(), timedOut = false;
  function timeout() { timedOut = true; fallback('timeout'); }
  var startTimer = setTimeout(timeout, IMPORT_TIMEOUT_MS);
  import(THREE_URL).then(function (THREE) {
    clearTimeout(startTimer);
    if (heroLive && !timedOut) startTimer = setTimeout(timeout, Math.max(0, startedAt + READY_TIMEOUT_MS - performance.now()));
    var W;
    try { W = makeWorld(THREE); } catch (e) { specOff(); fail(e); return; }
    if (heroLive && !timedOut) { try { buildHero(THREE, W); } catch (e) { fail(e); } }
    if (specCanvas) { try { buildSpec(THREE, W); } catch (e) { specOff(); if (window.console) console.error(e); } }
  }, function () {
    clearTimeout(startTimer);
    specOff();
    fallback('error');
  });

  /* ------------------------------------------------------------------ shared world: helpers, textures, materials */
  function makeWorld(THREE) {
    var W = {};
    var seed = 7;
    function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
    function rr(a, b) { return a + (b - a) * rnd(); }
    function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    W.rnd = rnd; W.rr = rr; W.clamp = clamp; W.lerp = lerp;
    W.seg = function (p, a, b) { return clamp((p - a) / (b - a), 0, 1); };
    W.outExpo = function (t) { return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); };
    W.outQuart = function (t) { return 1 - Math.pow(1 - t, 4); };
    W.outCubic = function (t) { return 1 - Math.pow(1 - t, 3); };
    W.outQuad = function (t) { return 1 - (1 - t) * (1 - t); };
    W.smooth = function (t) { return t * t * (3 - 2 * t); };

    /* value noise, periodic so textures tile */
    function valueNoise(n) {
      var lat = new Float32Array(n * n);
      for (var i = 0; i < lat.length; i++) lat[i] = rnd();
      function at(ix, iy) { return lat[(((iy % n) + n) % n) * n + (((ix % n) + n) % n)]; }
      return function (u, v) {
        var x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy;
        tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        return lerp(lerp(at(ix, iy), at(ix + 1, iy), tx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), tx), ty);
      };
    }
    var n2 = valueNoise(2), n3 = valueNoise(3), n4 = valueNoise(4), n6 = valueNoise(6), n8 = valueNoise(8), n16 = valueNoise(16), n24 = valueNoise(24), n64 = valueNoise(64), n96 = valueNoise(96);

    function canvasTex(size, draw, repeat, linear) {
      var c = document.createElement('canvas'); c.width = c.height = size;
      var ctx = c.getContext('2d'); draw(ctx, size);
      var t = new THREE.CanvasTexture(c);
      t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (repeat) t.repeat.set(repeat[0], repeat[1]);
      t.anisotropy = 8;
      return t;
    }
    W.canvasTex = canvasTex;
    function grain(ctx, size, amount) {
      var img = ctx.getImageData(0, 0, size, size), d = img.data;
      for (var i = 0; i < d.length; i += 4) { var n = (rnd() - 0.5) * amount; d[i] += n; d[i + 1] += n * 0.95; d[i + 2] += n * 0.85; }
      ctx.putImageData(img, 0, 0);
    }
    /* height field -> tangent-space normal map + roughness map */
    function heightMaps(size, hf, amp, roughBase, roughRange, repeat) {
      var H = new Float32Array(size * size), x, y;
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) H[y * size + x] = hf(x / size, y / size);
      var nc = document.createElement('canvas'); nc.width = nc.height = size; var nctx = nc.getContext('2d'); var nimg = nctx.createImageData(size, size);
      var rc = document.createElement('canvas'); rc.width = rc.height = size; var rctx = rc.getContext('2d'); var rimg = rctx.createImageData(size, size);
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
        var l = H[y * size + (x - 1 + size) % size], r = H[y * size + (x + 1) % size], u = H[((y - 1 + size) % size) * size + x], d = H[((y + 1) % size) * size + x];
        var nx = (l - r) * amp, ny = (d - u) * amp, len = Math.sqrt(nx * nx + ny * ny + 1), i = (y * size + x) * 4;
        nimg.data[i] = (nx / len * 0.5 + 0.5) * 255; nimg.data[i + 1] = (ny / len * 0.5 + 0.5) * 255; nimg.data[i + 2] = (1 / len * 0.5 + 0.5) * 255; nimg.data[i + 3] = 255;
        var rg = clamp(roughBase + (H[y * size + x] - 0.5) * roughRange, 0, 1) * 255;
        rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rg; rimg.data[i + 3] = 255;
      }
      nctx.putImageData(nimg, 0, 0); rctx.putImageData(rimg, 0, 0);
      function wrap(c) { var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8; return t; }
      return { normal: wrap(nc), rough: wrap(rc) };
    }

    var T = W.tex = {};
    /* dark warm earth */
    T.earth = canvasTex(512, function (ctx, s) {
      ctx.fillStyle = '#3a2f25'; ctx.fillRect(0, 0, s, s);
      for (var i = 0; i < 150; i++) {
        var x = rnd() * s, y = rnd() * s, r = rr(18, 100), u = rnd();
        var col = u < 0.5 ? '86,68,50' : '30,22,17';
        var g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(' + col + ',0.32)'); g.addColorStop(1, 'rgba(' + col + ',0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      grain(ctx, s, 22);
    }, [34, 34]);
    /* local patch near the house: tire tracks, a bit of spilled gravel */
    T.patch = canvasTex(1024, function (ctx, s) {
      ctx.clearRect(0, 0, s, s);
      var k = s / 40;
      function P(x, z) { return [(x + 21) * k, (z - 5 + 20) * k]; }
      function track(off, w, col, dash) {
        ctx.beginPath(); ctx.lineWidth = w; ctx.strokeStyle = col; ctx.lineCap = 'round';
        ctx.setLineDash(dash || []);
        var a = P(-21, 15 + off), b = P(-10, 11 + off), c = P(-1, 5.6 + off), d = P(9, 4.2 + off), e = P(19, 5.5 + off);
        ctx.moveTo(a[0], a[1]); ctx.bezierCurveTo(b[0], b[1], c[0] - 60, c[1], c[0], c[1]); ctx.bezierCurveTo(c[0] + 60, c[1], d[0], d[1], e[0], e[1]); ctx.stroke(); ctx.setLineDash([]);
      }
      [-0.85, 0.85].forEach(function (o) {
        track(o, 13, 'rgba(14,10,7,0.5)');
        track(o, 10, 'rgba(120,96,74,0.12)', [5, 7]);
        track(o - 0.2, 2.5, 'rgba(150,122,96,0.1)');
      });
      for (var i = 0; i < 260; i++) { var p = P(rr(-14, 10), rr(-4, 9)); ctx.fillStyle = 'rgba(' + (rnd() < 0.5 ? '130,112,92' : '20,14,10') + ',' + rr(0.08, 0.22).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(p[0], p[1], rr(1, 4), 0, 6.3); ctx.fill(); }
    });
    T.patch.wrapS = T.patch.wrapT = THREE.ClampToEdgeWrapping;
    T.grid = canvasTex(512, function (ctx, s) {
      ctx.clearRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(224,168,56,0.55)'; ctx.lineWidth = 1.5;
      for (var i = 1; i < 4; i++) { var v = i * 128 + 0.5; ctx.beginPath(); ctx.moveTo(v, 0); ctx.lineTo(v, s); ctx.moveTo(0, v); ctx.lineTo(s, v); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(224,168,56,0.9)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, s - 3, s - 3);
    });
    /* concrete: pale grey colour, grain normal, pits */
    T.concrete = canvasTex(256, function (ctx, s) {
      ctx.fillStyle = '#9a958c'; ctx.fillRect(0, 0, s, s);
      for (var i = 0; i < 420; i++) { ctx.fillStyle = 'rgba(58,52,46,' + rr(0.05, 0.25).toFixed(2) + ')'; ctx.fillRect(rnd() * s, rnd() * s, rr(1, 3), rr(1, 3)); }
      grain(ctx, s, 30);
    }, [1, 2.5]);
    var pits = []; for (var pi = 0; pi < 70; pi++) pits.push([rnd(), rnd(), rr(0.008, 0.03)]);
    var concreteMaps = heightMaps(256, function (u, v) {
      var h = 0.55 * n6(u, v) + 0.3 * n24(u, v) + 0.15 * n96(u, v);
      for (var i = 0; i < pits.length; i++) { var dx = Math.abs(u - pits[i][0]), dz = Math.abs(v - pits[i][1]); dx = Math.min(dx, 1 - dx); dz = Math.min(dz, 1 - dz); var d = Math.sqrt(dx * dx + dz * dz); if (d < pits[i][2]) h -= 0.4 * (1 - d / pits[i][2]); }
      return h;
    }, 12, 0.88, 0.25, [1, 2.5]);
    T.concreteN = concreteMaps.normal; // flat roughness 0.9 on the material instead of a map
    /* painted corrugated steel: faint mottling in the colour, micro-texture and roll seams in the normal */
    T.metal = canvasTex(256, function (ctx, s) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s);
      for (var i = 0; i < 70; i++) { var x = rnd() * s, y = rnd() * s, r = rr(14, 70); var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(0,0,0,' + rr(0.015, 0.05).toFixed(3) + ')'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
      ctx.fillStyle = 'rgba(0,0,0,0.07)'; ctx.fillRect(0, s * 0.5 - 1, s, 2);
      grain(ctx, s, 4);
    }, [1, 1]);
    var metalMaps = heightMaps(256, function (u, v) {
      var h = 0.6 * n4(u, v) + 0.3 * n16(u, v) + 0.1 * n64(u, v);
      if (Math.abs(v - 0.5) < 0.006) h -= 0.3;
      return h;
    }, 4, 0.5, 0.12, [1, 1]);
    T.metalN = metalMaps.normal; T.metalR = metalMaps.rough;
    /* wood: planks with grain lines, matching normal */
    T.wood = canvasTex(512, function (ctx, s) {
      var planks = 8, h = s / planks;
      for (var i = 0; i < planks; i++) {
        ctx.fillStyle = 'rgb(' + Math.round(rr(118, 144)) + ',' + Math.round(rr(72, 90)) + ',' + Math.round(rr(40, 54)) + ')';
        ctx.fillRect(0, i * h, s, h);
        for (var k = 0; k < 42; k++) {
          ctx.strokeStyle = 'rgba(' + (rnd() < 0.5 ? '40,24,12' : '176,128,80') + ',' + rr(0.08, 0.22).toFixed(2) + ')';
          ctx.lineWidth = rr(0.6, 1.8); var y = i * h + rnd() * h;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(s * 0.3, y + rr(-3, 3), s * 0.6, y + rr(-3, 3), s, y + rr(-2, 2)); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(18,10,5,0.85)'; ctx.fillRect(0, i * h + h - 2.5, s, 2.5);
        ctx.fillRect(rnd() * s, i * h, 2, h);
      }
      grain(ctx, s, 14);
    }, [1, 1]);
    var woodMaps = heightMaps(256, function (u, v) {
      var g = Math.sin(6.2832 * (v * 22 + 0.9 * n2(u, v) + 0.25 * n8(u, v)));
      var h = 0.5 + 0.22 * g + 0.15 * (n64(u, v) - 0.5);
      if ((v * 8) % 1 < 0.035) h -= 0.5;
      return h;
    }, 16, 0.78, 0.2, [1, 1]);
    T.woodN = woodMaps.normal; T.woodR = woodMaps.rough;
    T.spot = canvasTex(64, function (ctx, s) {
      var g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.clearRect(0, 0, s, s); ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    }, null, true);
    T.env = canvasTex(256, function (ctx, s) {
      var g = ctx.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, '#07060a'); g.addColorStop(0.42, '#1a1310'); g.addColorStop(0.5, '#5a3a1e'); g.addColorStop(0.53, '#1a120d'); g.addColorStop(1, '#0a0706');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
    T.env.wrapS = T.env.wrapT = THREE.ClampToEdgeWrapping;

    function withRepeat(tex, rx, ry) { var t = tex.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; }
    W.withRepeat = withRepeat;

    /* materials (shared by both renderers) */
    var M = W.M = {
      concrete: new THREE.MeshStandardMaterial({ map: T.concrete, normalMap: T.concreteN, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.9, metalness: 0 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.45, metalness: 0.75 }),
      steelFrame: new THREE.MeshStandardMaterial({ color: 0x1e1d1f, roughness: 0.5, metalness: 0.7 }),
      orange: new THREE.MeshStandardMaterial({ color: 0xa94a2b, map: T.metal, normalMap: T.metalN, normalScale: new THREE.Vector2(0.25, 0.25), roughnessMap: T.metalR, roughness: 1, metalness: 0.35, envMapIntensity: 0.8 }),
      orangeDark: new THREE.MeshStandardMaterial({ color: 0x6f2e17, roughness: 0.62, metalness: 0.15 }),
      wood: new THREE.MeshStandardMaterial({ map: withRepeat(T.wood, 4, 2.5), normalMap: withRepeat(T.woodN, 4, 2.5), normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: withRepeat(T.woodR, 4, 2.5), roughness: 1, metalness: 0 }),
      floor: new THREE.MeshStandardMaterial({ map: withRepeat(T.wood, 3, 2), roughness: 0.65, metalness: 0 }),
      lining: new THREE.MeshStandardMaterial({ color: 0xcfc1a8, roughness: 0.95, metalness: 0, side: THREE.BackSide }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1216, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.55, envMapIntensity: 2.2, clearcoat: 1, clearcoatRoughness: 0.03, depthWrite: false, side: THREE.DoubleSide }),
      zinc: new THREE.MeshStandardMaterial({ color: 0x4d5257, roughness: 0.42, metalness: 0.85, side: THREE.DoubleSide }),
      stake: new THREE.MeshStandardMaterial({ color: 0xcdb892, roughness: 0.9, metalness: 0 }),
      tape: new THREE.MeshStandardMaterial({ color: 0xe0a838, roughness: 0.6, emissive: 0xe0a838, emissiveIntensity: 0.5 }),
      string: new THREE.MeshBasicMaterial({ color: 0xe0a838 }),
      silhouette: new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1, metalness: 0, flatShading: true, transparent: true, opacity: 0.86 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffc27a, emissiveIntensity: 0 }),
      furniture: new THREE.MeshStandardMaterial({ color: 0x5a524a, roughness: 0.9, metalness: 0 }),
      bed: new THREE.MeshStandardMaterial({ color: 0xcfc4b3, roughness: 0.95, metalness: 0 }),
      cable: new THREE.LineBasicMaterial({ color: 0x55504a, transparent: true, opacity: 0.9 })
    };
    /* Concrete reads as pale grey concrete, not tan: the gold key light shades it but tints it only a little (the
       lit colour keeps 15% of its hue; any grey under that light would otherwise come out tan) */
    M.concrete.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
        'outgoingLight = mix(vec3(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))), outgoingLight, 0.15);\n#include <opaque_fragment>');
    };

    W.box = function (w, h, d, mat, x, y, z, noCast) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = !noCast; m.receiveShadow = true; return m;
    };
    W.boxBottom = function (w, h, d, mat, x, z) {
      var g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0);
      var m = new THREE.Mesh(g, mat); m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; return m;
    };

    /* Corrugated panel: trapezoid profile along absolute x so adjacent pieces line up; uv in metres so the maps tile evenly */
    W.corrugatedGeo = function (x0, x1, y0, y1, period, depth, originX) {
      function zAt(x) {
        var u = ((x - originX) / period) % 1; if (u < 0) u += 1;
        if (u < 0.28) return 0;
        if (u < 0.5) return -depth * (u - 0.28) / 0.22;
        if (u < 0.78) return -depth;
        return -depth * (1 - (u - 0.78) / 0.22);
      }
      var pts = [[x0, zAt(x0)]];
      var kStart = Math.floor((x0 - originX) / period), kEnd = Math.ceil((x1 - originX) / period);
      for (var k = kStart; k <= kEnd; k++) {
        var base = originX + k * period;
        [0.28, 0.5, 0.78, 1.0].forEach(function (f) { var x = base + f * period; if (x > x0 + 1e-5 && x < x1 - 1e-5) pts.push([x, zAt(x)]); });
      }
      pts.push([x1, zAt(x1)]);
      pts.sort(function (a, b) { return a[0] - b[0]; });
      var pos = [], uv = [];
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1];
        pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
        uv.push(a[0] * 0.5, y0 * 0.5, b[0] * 0.5, y0 * 0.5, b[0] * 0.5, y1 * 0.5, a[0] * 0.5, y0 * 0.5, b[0] * 0.5, y1 * 0.5, a[0] * 0.5, y1 * 0.5);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    };

    /* environment for reflections: dark dusk world, a warm light on the key side, a dim cool one opposite */
    W.makeEnv = function (renderer) {
      var pmrem = new THREE.PMREMGenerator(renderer);
      var envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(60, 24, 12), new THREE.MeshBasicMaterial({ map: T.env, side: THREE.BackSide })));
      var keyBall = new THREE.Mesh(new THREE.SphereGeometry(7, 12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.72, 0.38).multiplyScalar(7) }));
      keyBall.position.set(-24, 11, 30); envScene.add(keyBall);
      var fillBall = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.5, 0.8).multiplyScalar(0.9) }));
      fillBall.position.set(28, 16, -22); envScene.add(fillBall);
      var tex = pmrem.fromScene(envScene, 0.03).texture;
      pmrem.dispose();
      return tex;
    };

    /* product-shot rig: gold key low from front-left, cool fill, cool rim from behind, faint hemisphere */
    W.makeLights = function (scene, boost) {
      var L = {};
      L.keyA = new THREE.Vector3(-15, 8, 19); L.keyB = new THREE.Vector3(-21, 5, 15);
      L.keyColA = new THREE.Color(0xffc872); L.keyColB = new THREE.Color(0xffa84c);
      L.key = new THREE.DirectionalLight(L.keyColA, 3.0 * boost);
      L.key.position.copy(L.keyA); L.key.castShadow = true;
      L.key.shadow.mapSize.set(2048, 2048);
      var sc = L.key.shadow.camera; sc.left = -19; sc.right = 19; sc.top = 16; sc.bottom = -12; sc.near = 1; sc.far = 90;
      L.key.shadow.bias = -0.0004; L.key.shadow.normalBias = 0.05;
      L.key.target.position.set(-1.5, 1.5, 0.3);
      scene.add(L.key, L.key.target);
      L.fill = new THREE.DirectionalLight(0x5f7ab0, 0.5); L.fill.position.set(18, 10, -14); scene.add(L.fill);
      L.rim = new THREE.DirectionalLight(0x9fb6ff, 1.5 * boost); L.rim.position.set(10, 7, -22); L.rim.target.position.set(-1.5, 1.5, 0.3); scene.add(L.rim, L.rim.target);
      L.hemi = new THREE.HemisphereLight(0x2b2436, 0x1a120c, 0.55); scene.add(L.hemi);
      return L;
    };
    return W;
  }

  /* ------------------------------------------------------------------ hero: the build, played on the hero's clock */
  function buildHero(THREE, W) {
    var DEG = Math.PI / 180, M = W.M, T = W.tex, rnd = W.rnd, rr = W.rr, seg = W.seg, lerp = W.lerp;
    var outExpo = W.outExpo, outQuart = W.outQuart, outCubic = W.outCubic, outQuad = W.outQuad, smooth = W.smooth, box = W.box, boxBottom = W.boxBottom;
    var canvas = heroCanvas;

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(34, 1, 0.5, 700);
    var target = new THREE.Vector3();
    scene.environment = W.makeEnv(renderer);
    scene.environmentIntensity = 0.7;

    /* Sky dome: deep dusk (near-black zenith, warm dark horizon) that warms to a golden-hour band near the end */
    var skyU = {
      uGold: { value: 0 },
      uZenA: { value: new THREE.Color('#07060a') }, uMidA: { value: new THREE.Color('#1c1511') }, uHorA: { value: new THREE.Color('#3b2a19') },
      uZenB: { value: new THREE.Color('#15101d') }, uMidB: { value: new THREE.Color('#5c3620') }, uHorB: { value: new THREE.Color('#e9a24a') },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.22, 0.8).normalize() }, uSunCol: { value: new THREE.Color('#ffb860') }
    };
    var skyMat = new THREE.ShaderMaterial({
      uniforms: skyU, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: [
        'uniform float uGold; uniform vec3 uZenA, uMidA, uHorA, uZenB, uMidB, uHorB, uSunDir, uSunCol; varying vec3 vDir;',
        'void main(){',
        '  vec3 d = normalize(vDir); float h = clamp(d.y, 0.0, 1.0);',
        '  float band = pow(1.0 - h, 11.0); float glow = pow(1.0 - h, 3.2);',
        '  vec3 zen = mix(uZenA, uZenB, uGold); vec3 mid = mix(uMidA, uMidB, uGold); vec3 hor = mix(uHorA, uHorB, uGold);',
        '  vec3 col = mix(zen, mid, glow); col = mix(col, hor, band);',
        '  float s = max(dot(d, uSunDir), 0.0);',
        '  col += uSunCol * pow(s, 18.0) * (0.06 + 0.5 * uGold) * (1.0 - h);',
        '  if (d.y < 0.0) col = mix(col, uZenA, clamp(-d.y * 6.0, 0.0, 1.0));',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), skyMat));

    var L = W.makeLights(scene, 1);
    var fogA = new THREE.Color('#15100c'), fogB = new THREE.Color('#2a1a10');
    scene.fog = new THREE.Fog(fogA.clone(), 26, 115);

    /* Ground, tire-track patch, survey grid that draws itself in, layered ridges, four far silhouettes */
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), new THREE.MeshStandardMaterial({ map: T.earth, roughness: 1, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    var patch = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: T.patch, transparent: true, roughness: 1, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    patch.rotation.x = -Math.PI / 2; patch.position.set(-1, 0.006, 5); patch.receiveShadow = true; scene.add(patch);
    var gridU = { uMap: { value: T.grid }, uOpacity: { value: 0.5 }, uDraw: { value: 0 } };
    var gridMat = new THREE.ShaderMaterial({
      uniforms: gridU, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: [
        'uniform sampler2D uMap; uniform float uOpacity, uDraw; varying vec2 vUv;',
        'void main(){ vec4 c = texture2D(uMap, vUv * 12.0); float d = (vUv.x + vUv.y) * 0.5;',
        '  float a = c.a * uOpacity * smoothstep(uDraw, uDraw - 0.06, d);',
        '  gl_FragColor = vec4(c.rgb, a);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var grid = new THREE.Mesh(new THREE.PlaneGeometry(48, 48), gridMat);
    grid.rotation.x = -Math.PI / 2; grid.position.set(-1.5, 0.012, 0.5); scene.add(grid);

    /* Three layered ridges, each a ring of rolling hills around the site (two sines over a flat base) at its own
       depth, behind the trees. Unlit and outside the fog, so their colours can ramp on their own from the fog's
       colour (the fogged ground they stand on): the nearest a shade darker, each farther one taking more of the
       sky's haze above the horizon, as distant hills do at dusk. apply() keeps the ramp in step with the sky. */
    var RIDGES = [
      { r: 82, base: 4, a1: 4, f1: 11, p1: 0.4, a2: 1.8, f2: 29, p2: 1.9, haze: 0, shade: 0.6 },
      { r: 112, base: 7, a1: 6, f1: 9, p1: 2.1, a2: 2.5, f2: 23, p2: 0.3, haze: 0.3, shade: 1 },
      { r: 150, base: 11, a1: 9, f1: 7, p1: 4.0, a2: 3.5, f2: 17, p2: 2.6, haze: 0.65, shade: 1 }
    ];
    function ridgeGeo(d) {
      var SEG = 540, pos = [], idx = [];
      for (var i = 0; i <= SEG; i++) {
        var a = i / SEG * Math.PI * 2, x = Math.sin(a) * d.r, z = Math.cos(a) * d.r;
        var h = d.base + d.a1 * (0.5 + 0.5 * Math.sin(d.f1 * a + d.p1)) + d.a2 * (0.5 + 0.5 * Math.sin(d.f2 * a + d.p2));
        pos.push(x, -1, z, x, h, z);
        if (i < SEG) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      return g;
    }
    var ridges = RIDGES.map(function (d) {
      var m = new THREE.Mesh(ridgeGeo(d), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.DoubleSide }));
      m.userData.haze = d.haze; m.userData.shade = d.shade; scene.add(m); return m;
    });
    var hazeCol = new THREE.Color(), hazeMid = new THREE.Color(), hazeHor = new THREE.Color();
    function ridgeColours(gold) {
      // the sky shader's colour about 5 degrees above the horizon (h = 0.08), where the far crests stand
      var h = 0.08, glow = Math.pow(1 - h, 3.2), band = Math.pow(1 - h, 11);
      hazeCol.copy(skyU.uZenA.value).lerp(skyU.uZenB.value, gold);
      hazeMid.copy(skyU.uMidA.value).lerp(skyU.uMidB.value, gold);
      hazeHor.copy(skyU.uHorA.value).lerp(skyU.uHorB.value, gold);
      hazeCol.lerp(hazeMid, glow).lerp(hazeHor, band);
      ridges.forEach(function (m) { m.material.color.copy(scene.fog.color).lerp(hazeCol, m.userData.haze).multiplyScalar(m.userData.shade); });
    }
    ridgeColours(0);
    function silhouette(x, z, s) {
      var g = new THREE.Group();
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * s, 0.18 * s, 2.6 * s, 6), M.silhouette); trunk.position.y = 1.3 * s; g.add(trunk);
      [[0, 3.0, 0, 1.6], [0.7, 3.9, 0.3, 1.25], [-0.6, 4.2, -0.3, 1.1], [0.1, 5.0, 0.1, 0.9]].forEach(function (b) {
        var m = new THREE.Mesh(new THREE.IcosahedronGeometry(b[3] * s, 1), M.silhouette); m.position.set(b[0] * s, b[1] * s, b[2] * s); g.add(m);
      });
      g.position.set(x, 0, z); g.rotation.y = rr(0, 6); scene.add(g);
    }
    [[-36, -64, 1.5], [-12, -72, 1.7], [18, -68, 1.4], [44, -58, 1.6]].forEach(function (t) { silhouette(t[0], t[1], t[2]); });

    /* Stage 1: stakes and string lines around the footprint */
    var stakePts = [[-10.2, -1.9], [-5.0, -1.9], [6.7, -1.9], [6.7, 2.9], [-5.0, 2.9], [-10.2, 2.9]];
    var stakes = stakePts.map(function (pt) {
      var g = new THREE.Group();
      g.add(boxBottom(0.05, 0.75, 0.05, M.stake, 0, 0), box(0.07, 0.06, 0.07, M.tape, 0, 0.66, 0));
      g.position.set(pt[0], 0, pt[1]); scene.add(g); return g;
    });
    var stringGeo = new THREE.BoxGeometry(1, 0.014, 0.014); stringGeo.translate(0.5, 0, 0);
    function stringLine(a, b) {
      var dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      var m = new THREE.Mesh(stringGeo, M.string);
      m.position.set(a[0], 0.56, a[1]); m.rotation.y = -Math.atan2(dz, dx); m.scale.x = len; m.userData.len = len;
      scene.add(m); return m;
    }
    var strings = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4]].map(function (e) { return stringLine(stakePts[e[0]], stakePts[e[1]]); });

    /* Stage 2: ten concrete pillars (each with a puff of dust as it rises) and the black steel base frame */
    var pillarGeo = new THREE.BoxGeometry(0.36, 0.9, 0.36); pillarGeo.translate(0, 0.45, 0);
    var pillars = [], pillarPos = [];
    [-5.3, -2.65, 0, 2.65, 5.3].forEach(function (x) {
      [-0.88, 0.88].forEach(function (z) {
        var m = new THREE.Mesh(pillarGeo, M.concrete); m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; scene.add(m); pillars.push(m); pillarPos.push([x, z]);
      });
    });
    var PUFF = 26, puffPos = [], puffDir = [], puffSeed = [], puffIdx = [];
    pillarPos.forEach(function (pp, i) {
      for (var k = 0; k < PUFF; k++) {
        var a = rr(0, 6.283), rad = rr(0.18, 0.3);
        puffPos.push(pp[0] + Math.cos(a) * rad, 0.03, pp[1] + Math.sin(a) * rad);
        puffDir.push(Math.cos(a) * rr(0.5, 1), rr(0.1, 0.4), Math.sin(a) * rr(0.5, 1));
        puffSeed.push(rnd()); puffIdx.push(i);
      }
    });
    var puffGeo = new THREE.BufferGeometry();
    puffGeo.setAttribute('position', new THREE.Float32BufferAttribute(puffPos, 3));
    puffGeo.setAttribute('aDir', new THREE.Float32BufferAttribute(puffDir, 3));
    puffGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(puffSeed, 1));
    puffGeo.setAttribute('aPillar', new THREE.Float32BufferAttribute(puffIdx, 1));
    var puffU = { uT: { value: new Array(10).fill(0) }, uSize: { value: 220 }, uMap: { value: T.spot }, uColor: { value: new THREE.Color(0x8a7458) } };
    var puffMat = new THREE.ShaderMaterial({
      uniforms: puffU, transparent: true, depthWrite: false,
      vertexShader: [
        'attribute vec3 aDir; attribute float aSeed; attribute float aPillar; uniform float uT[10]; uniform float uSize; varying float vA;',
        'void main(){ float t = uT[int(aPillar + 0.5)]; float life = clamp(t, 0.0, 1.0); float e = 1.0 - pow(1.0 - life, 3.0);',
        '  vec3 p = position + aDir * (0.15 + 1.4 * e); p.y += (0.1 + 0.9 * e) * (0.6 + 0.5 * aSeed);',
        '  vA = (1.0 - life) * smoothstep(0.0, 0.08, life) * 0.7;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = uSize * (0.5 + 1.6 * e) * (0.6 + 0.6 * aSeed) / -mv.z; gl_Position = projectionMatrix * mv; }'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap; uniform vec3 uColor; varying float vA;',
        'void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA; gl_FragColor = vec4(uColor, a);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var puffs = new THREE.Points(puffGeo, puffMat); puffs.frustumCulled = false; scene.add(puffs);

    var beamsLong = [-0.88, 0.88].map(function (z) { var m = box(12.6, 0.2, 0.14, M.steel, 0, 1.0, z); m.userData.z = z; scene.add(m); return m; });
    var beamsCross = [-5.3, -2.65, 0, 2.65, 5.3].map(function (x) { var m = box(0.14, 0.2, 1.9, M.steel, x, 1.0, 0); scene.add(m); return m; });

    /* Stage 3: the closed 40 ft HQ container (12.2 x 2.9 x 2.44), lowered on a crane cable */
    var CL = 12.2, CH = 2.9, CW = 2.44, hx = CL / 2, hz = CW / 2, PERIOD = 0.29, DEPTH = 0.04;
    var container = new THREE.Group(); container.position.y = 1.1; scene.add(container);
    function wall(geo, mat, rotY, x, z) {
      var m = new THREE.Mesh(geo, mat); m.rotation.y = rotY; m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true; container.add(m); return m;
    }
    wall(W.corrugatedGeo(-hx, hx, 0, CH, PERIOD, DEPTH, -hx), M.orange, Math.PI, 0, -hz);
    wall(W.corrugatedGeo(-hz, hz, 0, CH, PERIOD, DEPTH, -hz), M.orange, -Math.PI / 2, -hx, 0);
    wall(W.corrugatedGeo(-hz, hz, 0, CH, PERIOD, DEPTH, -hz), M.orange, Math.PI / 2, hx, 0);
    [[-hx, -5.4], [-2.4, -1.4], [1.4, 2.4], [5.4, hx]].forEach(function (s) { wall(W.corrugatedGeo(s[0], s[1], 0, CH, PERIOD, DEPTH, -hx), M.orange, 0, 0, hz); });

    var cutouts = [], glassPanels = [];
    function glassUnit(x0, x1, y0, y1, isDoor, fromX) {
      var g = new THREE.Group(), w = x1 - x0, h = y1 - y0, F = 0.07, D = 0.08;
      g.add(box(w, F, D, M.steel, 0, h / 2 - F / 2, 0), box(w, F, D, M.steel, 0, -h / 2 + F / 2, 0),
            box(F, h, D, M.steel, -w / 2 + F / 2, 0, 0), box(F, h, D, M.steel, w / 2 - F / 2, 0, 0));
      var nV = isDoor ? 1 : 2;
      for (var i = 1; i <= nV; i++) g.add(box(0.05, h, 0.06, M.steel, -w / 2 + (w / (nV + 1)) * i, 0, 0));
      [0.34, 0.67].forEach(function (f) { g.add(box(w, 0.035, 0.05, M.steel, 0, -h / 2 + h * f, 0)); });
      var pane = new THREE.Mesh(new THREE.PlaneGeometry(w - F * 2, h - F * 2), M.glass); pane.renderOrder = 2; g.add(pane);
      g.position.set((x0 + x1) / 2, (y0 + y1) / 2, hz + 0.03); g.userData.restX = (x0 + x1) / 2; g.userData.fromX = fromX; container.add(g); return g;
    }
    [[-5.4, -2.4, -8], [-1.4, 1.4, -6], [2.4, 5.4, 8]].forEach(function (o, i) {
      wall(W.corrugatedGeo(o[0], o[1], 2.7, CH, PERIOD, DEPTH, -hx), M.orange, 0, 0, hz);
      wall(W.corrugatedGeo(o[0], o[1], 0, 0.2, PERIOD, DEPTH, -hx), M.orange, 0, 0, hz);
      var fade = M.orange.clone(); fade.transparent = true;
      cutouts.push(wall(W.corrugatedGeo(o[0], o[1], 0.2, 2.7, PERIOD, DEPTH, -hx), fade, 0, 0, hz));
      glassPanels.push(glassUnit(o[0], o[1], 0.2, 2.7, i === 1, o[2]));
    });
    [-hz, hz].forEach(function (z) {
      container.add(box(CL, 0.2, 0.12, M.steelFrame, 0, 0.1, z * 0.98), box(CL, 0.16, 0.12, M.steelFrame, 0, CH - 0.08, z * 0.98));
    });
    [-hx, hx].forEach(function (x) { [-hz, hz].forEach(function (z) { container.add(box(0.18, CH, 0.18, M.steelFrame, x * 0.995, CH / 2, z * 0.97)); }); });
    [-0.45, 0.45].forEach(function (z) { container.add(box(0.05, CH - 0.5, 0.05, M.steelFrame, hx + 0.05, CH / 2, z)); });
    container.add(box(CL, 0.08, CW, M.orangeDark, 0, CH - 0.04, 0));
    container.add(box(CL - 0.2, 0.1, CW - 0.2, M.steel, 0, 0.05, 0));
    var lining = new THREE.Mesh(new THREE.BoxGeometry(CL - 0.16, CH - 0.2, CW - 0.16), M.lining);
    lining.position.set(0, CH / 2 + 0.02, 0); lining.receiveShadow = true; container.add(lining);
    var floor = new THREE.Mesh(new THREE.BoxGeometry(CL - 0.2, 0.04, CW - 0.2), M.floor); floor.position.y = 0.14; floor.receiveShadow = true; container.add(floor);
    container.add(box(1.9, 0.45, 1.5, M.bed, -3.6, 0.38, -0.35, true), box(1.8, 0.55, 0.8, M.furniture, 3.2, 0.42, -0.6, true), box(0.9, 0.75, 0.9, M.furniture, 0.3, 0.52, -0.6, true));
    var lamps = [-3.8, 0, 3.8].map(function (x) { var m = box(0.9, 0.03, 0.2, M.lamp, x, CH - 0.1, 0, true); container.add(m); return m; });
    var plights = [-3.8, 0, 3.8].map(function (x) { var l = new THREE.PointLight(0xffb35a, 0, 13, 2); l.position.set(x, CH - 0.5, 0.2); container.add(l); return l; });

    /* crane rig: a thin cable from above the frame, a spreader bar, four slings to the corners */
    var rig = new THREE.Group(); scene.add(rig);
    rig.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 90, 0)]), M.cable));
    rig.add(box(0.22, 0.34, 0.18, M.steel, 0, -0.2, 0, true), box(2.8, 0.1, 0.12, M.steel, 0, -0.55, 0, true));
    var slingPts = [];
    [[-1.3, hx * 0.92, hz * 0.8], [1.3, hx * 0.92, hz * 0.8], [-1.3, -hx * 0.92, -hz * 0.8], [1.3, -hx * 0.92, -hz * 0.8]].forEach(function (s, i) {
      var sx = i % 2 === 0 ? -1.35 : 1.35, cx = i < 2 ? (i === 0 ? -hx * 0.92 : hx * 0.92) : (i === 2 ? -hx * 0.92 : hx * 0.92), cz = i < 2 ? hz * 0.8 : -hz * 0.8;
      slingPts.push(new THREE.Vector3(sx, -0.55, 0), new THREE.Vector3(cx, -1.6, cz));
    });
    var slingMat = M.cable.clone();
    var slings = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(slingPts), slingMat); rig.add(slings);

    /* Stage 5: canopy on two columns, wooden deck, three steps */
    var canopy = new THREE.Group(); canopy.position.set(0, 4.12, 0.9); canopy.userData.restY = 4.12; scene.add(canopy);
    var sheet = new THREE.Mesh(W.corrugatedGeo(-9.7, -5.2, -1.5, 1.5, 0.11, 0.02, -9.7), M.zinc);
    sheet.rotation.x = -Math.PI / 2; sheet.castShadow = true; sheet.receiveShadow = true; canopy.add(sheet);
    canopy.add(box(4.5, 0.1, 0.08, M.steel, -7.45, -0.08, -1.46), box(4.5, 0.1, 0.08, M.steel, -7.45, -0.08, 1.46),
               box(0.08, 0.1, 3.0, M.steel, -9.66, -0.08, 0), box(0.08, 0.1, 3.0, M.steel, -5.24, -0.08, 0));
    [-8.6, -7.45, -6.3].forEach(function (x) { canopy.add(box(0.06, 0.06, 3.0, M.steel, x, -0.1, 0)); });
    var canopyLamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), M.lamp); canopyLamp.position.set(-7.4, -0.22, 0); canopy.add(canopyLamp);
    var canopyLight = new THREE.PointLight(0xffb35a, 0, 11, 2); canopyLight.position.set(-7.4, -0.4, 0); canopy.add(canopyLight);
    var columns = [[-9.58, 2.3], [-9.58, -0.5]].map(function (c) { var m = boxBottom(0.12, 4.12, 0.12, M.steel, c[0], c[1]); scene.add(m); return m; });

    var deck = new THREE.Group(); scene.add(deck);
    deck.add(box(4.3, 0.1, 2.8, M.wood, -7.3, 1.05, 0.9));
    deck.add(box(4.3, 0.16, 0.06, M.steel, -7.3, 1.0, 2.33), box(4.3, 0.16, 0.06, M.steel, -7.3, 1.0, -0.53),
             box(0.06, 0.16, 2.8, M.steel, -9.48, 1.0, 0.9), box(0.06, 0.16, 2.8, M.steel, -5.12, 1.0, 0.9));
    [[-9.3, 2.15], [-9.3, -0.35], [-5.35, 2.15], [-5.35, -0.35]].forEach(function (c) { deck.add(boxBottom(0.1, 1.0, 0.1, M.steel, c[0], c[1])); });
    var steps = [0, 1, 2].map(function (i) {
      var g = new THREE.Group(), top = 1.1 - (i + 1) * 0.275;
      g.add(box(1.8, top - 0.02, 0.4, M.steel, 0, (top - 0.02) / 2, 0), box(1.8, 0.05, 0.42, M.wood, 0, top - 0.025, 0));
      g.userData.restZ = 2.5 + i * 0.4; g.position.set(-7.3, 0, g.userData.restZ); scene.add(g); return g;
    });

    /* dust motes drifting in the key light, the whole hero long */
    var MOTES = 260, motePos = [], moteSeed = [];
    for (var mi = 0; mi < MOTES; mi++) { motePos.push(rr(-14, 9), rr(0.2, 6.5), rr(-3, 7)); moteSeed.push(rnd()); }
    var moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePos, 3));
    moteGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(moteSeed, 1));
    var moteU = { uTime: { value: 0 }, uMap: { value: T.spot }, uColor: { value: new THREE.Color(0xffd28a) }, uSize: { value: 60 } };
    var moteMat = new THREE.ShaderMaterial({
      uniforms: moteU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute float aSeed; uniform float uTime; uniform float uSize; varying float vA;',
        'void main(){ vec3 p = position; float s = aSeed * 6.2832;',
        '  p.x += sin(uTime * 0.09 + s) * 0.7 + sin(uTime * 0.23 + s * 2.0) * 0.15; p.y += sin(uTime * 0.13 + s * 1.7) * 0.35; p.z += cos(uTime * 0.11 + s * 1.3) * 0.5;',
        '  vA = 0.22 + 0.2 * sin(uTime * 0.8 + s * 3.0);',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_PointSize = uSize * (0.5 + aSeed) / -mv.z; gl_Position = projectionMatrix * mv; }'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap; uniform vec3 uColor; varying float vA;',
        'void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA; gl_FragColor = vec4(uColor * a, a);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false; scene.add(motes);

    /* landing settles: a 120 ms ease-out dip the moment a piece arrives */
    var settles = {};
    function settle(key, landed, now) {
      if (!landed) { delete settles[key]; return 0; }
      if (settles[key] === undefined) settles[key] = now;
      var e = (now - settles[key]) / 120;
      return e >= 1 ? 0 : 1 - outQuad(e);
    }

    /* Timeline: the clock's progress 0..1 in construction order; a seek back (the rail, Ver de nuevo) reverses it */
    var introStart = 0;
    function apply(p, now) {
      if (!introStart) introStart = now;
      gridU.uDraw.value = reduced ? 1.2 : 0.02 + 1.18 * outExpo(Math.min(1, (now - introStart) / 900));
      gridU.uOpacity.value = 0.5 * (1 - seg(p, 0.2, 0.34)); grid.visible = gridU.uOpacity.value > 0.002;
      stakes.forEach(function (s, i) {
        var v = outExpo(seg(p, 0.015 + i * 0.012, 0.085 + i * 0.012)) * (1 - outQuart(seg(p, 0.25 + i * 0.006, 0.31 + i * 0.006)));
        s.scale.y = Math.max(v, 0.0001); s.visible = v > 0.002;
      });
      strings.forEach(function (l, i) {
        var d = outQuart(seg(p, 0.075 + i * 0.009, 0.14 + i * 0.009)) * (1 - outQuart(seg(p, 0.235 + i * 0.005, 0.29 + i * 0.005)));
        l.scale.x = Math.max(d * l.userData.len, 0.0001); l.visible = d > 0.002;
      });
      var anyPuff = false;
      pillars.forEach(function (m, i) {
        var raw = seg(p, 0.14 + i * 0.007, 0.205 + i * 0.007), t = outExpo(raw);
        m.scale.y = Math.max(t * (1 - 0.04 * settle('pil' + i, raw >= 1, now)), 0.0001); m.visible = t > 0.002;
        puffU.uT.value[i] = raw; if (raw > 0 && raw < 1) anyPuff = true;
      });
      puffs.visible = anyPuff;
      beamsLong.forEach(function (m) { var t = outExpo(seg(p, 0.225, 0.3)); m.position.z = m.userData.z + (m.userData.z < 0 ? -1 : 1) * (1 - t) * 5; m.visible = t > 0.002; });
      beamsCross.forEach(function (m, i) { var t = outExpo(seg(p, 0.245 + i * 0.008, 0.31 + i * 0.008)); m.scale.z = Math.max(t, 0.0001); m.visible = t > 0.002; });

      var cRaw = seg(p, 0.33, 0.475), c = outQuart(cRaw);
      container.position.y = 1.1 + (1 - c) * 9 - 0.05 * settle('box', cRaw >= 1, now); container.visible = c > 0.002;
      var rise = outCubic(seg(p, 0.49, 0.56));
      rig.position.y = container.position.y + CH + 1.6 + rise * 70; rig.visible = container.visible && rise < 0.999;
      slingMat.opacity = 0.9 * (1 - seg(p, 0.478, 0.492)); slings.visible = slingMat.opacity > 0.01;

      cutouts.forEach(function (m, i) {
        var t = outCubic(seg(p, 0.5 + i * 0.02, 0.565 + i * 0.02));
        m.position.z = hz - t * 0.6; m.material.opacity = 1 - t; m.visible = t < 0.995;
      });
      glassPanels.forEach(function (g, i) {
        var raw = seg(p, [0.52, 0.575, 0.545][i], [0.635, 0.69, 0.66][i]), t = outExpo(raw);
        g.position.x = g.userData.restX + g.userData.fromX * (1 - t); g.visible = t > 0.002;
      });

      columns.forEach(function (m, i) { var raw = seg(p, 0.68 + i * 0.02, 0.745 + i * 0.02), t = outExpo(raw); m.scale.y = Math.max(t * (1 - 0.03 * settle('col' + i, raw >= 1, now)), 0.0001); m.visible = t > 0.002; });
      var cpRaw = seg(p, 0.72, 0.81), cp = outQuart(cpRaw);
      canopy.position.y = canopy.userData.restY + (1 - cp) * 6 - 0.04 * settle('canopy', cpRaw >= 1, now); canopy.visible = cp > 0.002;
      var dkRaw = seg(p, 0.76, 0.845), dk = outExpo(dkRaw);
      deck.position.x = -(1 - dk) * 7; deck.position.y = -0.03 * settle('deck', dkRaw >= 1, now); deck.visible = dk > 0.002;
      steps.forEach(function (g, i) { var raw = seg(p, 0.8 + i * 0.015, 0.86 + i * 0.015), t = outExpo(raw); g.position.z = g.userData.restZ + (1 - t) * 4; g.position.y = -0.02 * settle('step' + i, raw >= 1, now); g.visible = t > 0.002; });

      /* Stage 6: golden-hour band rises on the horizon, the key drops low and warm, interior lights glow and spill */
      var gold = smooth(seg(p, 0.8, 0.93)), inside = outCubic(seg(p, 0.845, 0.91));
      L.key.color.copy(L.keyColA).lerp(L.keyColB, gold); L.key.intensity = (3.0 + 0.6 * gold) * boost; L.key.position.lerpVectors(L.keyA, L.keyB, gold);
      L.fill.intensity = 0.5 - 0.15 * gold;
      L.rim.intensity = 1.5 * boost * (1 + 0.3 * gold);
      L.hemi.intensity = 0.55 + 0.15 * gold;
      scene.environmentIntensity = 0.7 + 0.2 * gold;
      skyU.uGold.value = gold; skyU.uSunDir.value.copy(L.key.position).normalize();
      scene.fog.color.copy(fogA).lerp(fogB, gold);
      ridgeColours(gold);
      M.lamp.emissiveIntensity = inside * 3.5;
      plights.forEach(function (l) { l.intensity = inside * 42; }); canopyLight.intensity = inside * 16;
      renderer.toneMappingExposure = baseExposure + 0.05 * gold;
      bloomStrength = inside * 0.85;
      moteU.uTime.value = now * 0.001;
    }

    /* Camera: starts wide, settles lower and closer so the house fills the frame, ends on a low three-quarter angle.
       The page keeps the headline on screen the whole time, so the frame follows the page's layout, chosen by the
       same media rule as css/site.css (window.MODERA.NARROW_MEDIA), never by the canvas shape alone:
       - wide layout (headline column on the left): the lens shifts by LENS_X of the width, so the house centre sits
         at 70% and the house stays in the right 60% (css --house-x centres the end controls under it). A window
         narrower than WIDE_ASPECT (4:3, or taller than wide) gets a taller field of view, so the house keeps the
         same share of the width without stepping back into the fog;
       - narrow layout (copy on top, caption panel at the bottom): the lens shifts down by LENS_Y of the height; a
         phone on its side (landscape canvas, short band between copy and panel) shifts up by LENS_Y_SIDEWAYS. */
    var LENS_X = 0.2, LENS_Y = 0.07, LENS_Y_SIDEWAYS = 0.02, WIDE_ASPECT = 1.6;
    var narrowMq = window.matchMedia((window.MODERA && window.MODERA.NARROW_MEDIA) || '(max-width: 900px)');
    var narrow = narrowMq.matches;
    var boost = 1, baseExposure = 1.0;
    function placeCamera(p, px, py, orbitDeg) {
      var t0 = seg(p, 0, 0.3), tc = outCubic(seg(p, 0.3, 1.0)), t1 = outQuart(seg(p, 0.84, 0.95));
      var az = (-58 + 25 * p + 3 * px + orbitDeg) * DEG, el, r, tx, ty;
      if (narrow) {
        el = (lerp(12, 9.5, tc) - 1.5 * py) * DEG;
        r = lerp(32, 29, tc) + 7 * t1;
        tx = lerp(lerp(-3.6, -1.1, t0), -2.2, t1);
        ty = lerp(lerp(0.8, 3.4, t0), 2.5, t1);
      } else {
        el = (lerp(11, 6.5, tc) - 1.5 * py) * DEG;
        r = lerp(31, 28, tc);
        tx = lerp(lerp(-2.8, -1.6, t0), -2.6, t1);
        ty = lerp(1.9, 1.6, tc);
      }
      target.set(tx, ty, 0.3);
      camera.position.set(target.x + r * Math.cos(el) * Math.sin(az), target.y + r * Math.sin(el), target.z + r * Math.cos(el) * Math.cos(az));
      camera.lookAt(target);
    }

    /* Bloom: scene to an HDR target, bright pass at quarter size, two blur passes, additive composite (tone-mapped once, here) */
    var quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    var rtScene = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4 });
    var rtA = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
    var rtB = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
    var threshMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uThr: { value: 0.9 } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D tDiffuse; uniform float uThr; varying vec2 vUv; void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4(c * smoothstep(uThr, uThr + 0.7, l), 1.0); }' });
    var blurMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: [
        'uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;',
        'void main(){ float w0 = 0.227027, w1 = 0.1945946, w2 = 0.1216216, w3 = 0.054054, w4 = 0.016216;',
        '  vec3 c = texture2D(tDiffuse, vUv).rgb * w0;',
        '  c += (texture2D(tDiffuse, vUv + uDir).rgb + texture2D(tDiffuse, vUv - uDir).rgb) * w1;',
        '  c += (texture2D(tDiffuse, vUv + uDir * 2.0).rgb + texture2D(tDiffuse, vUv - uDir * 2.0).rgb) * w2;',
        '  c += (texture2D(tDiffuse, vUv + uDir * 3.0).rgb + texture2D(tDiffuse, vUv - uDir * 3.0).rgb) * w3;',
        '  c += (texture2D(tDiffuse, vUv + uDir * 4.0).rgb + texture2D(tDiffuse, vUv - uDir * 4.0).rgb) * w4;',
        '  gl_FragColor = vec4(c, 1.0); }'
      ].join('\n') });
    var compMat = new THREE.ShaderMaterial({ uniforms: { tScene: { value: null }, tBloom: { value: null }, uStrength: { value: 0 } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
      fragmentShader: [
        'uniform sampler2D tScene, tBloom; uniform float uStrength; varying vec2 vUv;',
        'void main(){ vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uStrength; gl_FragColor = vec4(c, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n') });
    var quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), threshMat); quad.frustumCulled = false;
    var quadScene = new THREE.Scene(); quadScene.add(quad);
    var quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    var bloomStrength = 0, lastInfo = { calls: 0, triangles: 0 };
    /* always through the offscreen target so every program compiles once at load (switching targets mid-play recompiles them) */
    function renderFrame() {
      renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
      lastInfo.calls = renderer.info.render.calls; lastInfo.triangles = renderer.info.render.triangles;
      if (bloomStrength >= 0.01) {
        quad.material = threshMat; threshMat.uniforms.tDiffuse.value = rtScene.texture;
        renderer.setRenderTarget(rtA); renderer.render(quadScene, quadCam);
        quad.material = blurMat;
        for (var i = 0; i < 2; i++) {
          blurMat.uniforms.tDiffuse.value = rtA.texture; blurMat.uniforms.uDir.value.set(1.4 / rtA.width, 0);
          renderer.setRenderTarget(rtB); renderer.render(quadScene, quadCam);
          blurMat.uniforms.tDiffuse.value = rtB.texture; blurMat.uniforms.uDir.value.set(0, 1.4 / rtA.height);
          renderer.setRenderTarget(rtA); renderer.render(quadScene, quadCam);
        }
      }
      quad.material = compMat; compMat.uniforms.tScene.value = rtScene.texture; compMat.uniforms.tBloom.value = rtA.texture; compMat.uniforms.uStrength.value = bloomStrength;
      renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
    }

    function resize() {
      var w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h || stopped) return;
      renderer.setSize(w, h, false);
      var aspect = w / h;
      narrow = narrowMq.matches;
      camera.aspect = aspect;
      camera.fov = narrow ? 56 : 2 * Math.atan(Math.tan(17 * DEG) * Math.max(1, WIDE_ASPECT / aspect)) / DEG;
      // lens shift, not a turn (see the camera note above); setViewOffset also updates the projection
      camera.setViewOffset(w, h, narrow ? 0 : -LENS_X * w, narrow ? (aspect < 1 ? -LENS_Y * h : LENS_Y_SIDEWAYS * h) : 0, w, h);
      boost = narrow ? 1.45 : 1; baseExposure = narrow ? 1.08 : 1.0;
      var pr = renderer.getPixelRatio();
      rtScene.setSize(Math.round(w * pr), Math.round(h * pr));
      rtA.setSize(Math.max(2, Math.round(w * pr / 4)), Math.max(2, Math.round(h * pr / 4)));
      rtB.setSize(rtA.width, rtA.height);
    }
    resize();
    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas);
    else window.addEventListener('resize', resize);
    if (narrowMq.addEventListener) narrowMq.addEventListener('change', resize);

    /* The visible house (frame, container, deck, canopy, steps) as a screen box in CSS pixels at the last frame,
       so a test can check it stays clear of the page copy */
    var houseParts = [container, canopy, deck].concat(columns, steps, pillars, beamsLong, beamsCross);
    var corner = new THREE.Vector3();
    function houseRect() {
      scene.updateMatrixWorld();
      var r = canvas.getBoundingClientRect(), out = null;
      houseParts.forEach(function (part) {
        part.traverseVisible(function (m) {
          if (!m.isMesh) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          var b = m.geometry.boundingBox; // each part's own box: tight for these box-shaped pieces
          for (var i = 0; i < 8; i++) {
            corner.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).project(camera);
            var x = r.left + (corner.x + 1) / 2 * r.width, y = r.top + (1 - corner.y) / 2 * r.height;
            if (!out) out = { left: x, top: y, right: x, bottom: y };
            out.left = Math.min(out.left, x); out.right = Math.max(out.right, x); out.top = Math.min(out.top, y); out.bottom = Math.max(out.bottom, y);
          }
        });
      });
      return out;
    }

    /* The centre of the middle pillar of the front row, in CSS pixels at the last frame, so a test can sample the
       concrete's colour on screen (the end pillars hide behind the deck and the steps at the end) */
    var pillarMid = new THREE.Vector3();
    function pillarScreenPoint() {
      scene.updateMatrixWorld();
      var r = canvas.getBoundingClientRect();
      pillarMid.set(0, 0.45, 0).applyMatrix4(pillars[5].matrixWorld).project(camera);
      return { x: r.left + (pillarMid.x + 1) / 2 * r.width, y: r.top + (1 - pillarMid.y) / 2 * r.height };
    }

    /* Slow-device probe (see the gate at the top). Counts the frames that drew the scene while the build moved, with
       the tab visible and the hero on screen, until they add up to PROBE_MS; their median above SLOW_FRAME_MS means
       the build would crawl (the clock moves at most 50 ms per frame), so the hero stops and hands over ('slow').
       The median, not the mean: one long task just under STALL_MS among fast frames (a script, a garbage collection)
       would lift a mean over the line on a capable phone, and it leaves the median where the device really is.
       A gap over STALL_MS is a stall (one long task on the page), not a frame, and is left out; but STALL_LIMIT of
       them before the frames add up is a device that only stalls, so that is 'slow' too.
       It runs only while the hero draws: each drawn frame wakes it, an idle frame puts it back to sleep. */
    var drawn = 0, stopped = false;
    var probe = { frames: [], sum: 0, stalls: 0, last: 0, drawn: -1, p: -1, raf: 0, onScreen: true, done: false };
    function median(list) {
      var s = list.slice().sort(function (a, b) { return a - b; }), m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    function probeTick(now) {
      probe.raf = 0;
      if (probe.done || stopped) return;
      var hero = window.obraHero, p = hero && typeof hero.progress === 'function' ? hero.progress() : -1;
      var drew = drawn !== probe.drawn;
      if (probe.last && drew && p !== probe.p && probe.onScreen && !document.hidden) {
        var dt = now - probe.last;
        if (dt > STALL_MS) probe.stalls++;
        else { probe.sum += dt; probe.frames.push(dt); }
      }
      probe.last = now; probe.drawn = drawn; probe.p = p;
      if (probe.sum >= PROBE_MS || probe.stalls >= STALL_LIMIT) {
        probe.done = true;
        var mid = probe.frames.length ? median(probe.frames) : null;
        gate.frameMs = mid === null ? null : Math.round(mid * 10) / 10;
        if (probe.stalls >= STALL_LIMIT || mid > SLOW_FRAME_MS) { stopped = true; fallback('slow'); }
        return;
      }
      if (drew) probe.raf = requestAnimationFrame(probeTick);
      else probe.last = 0;
    }
    function probeWake() { if (!probe.raf && !probe.done) probe.raf = requestAnimationFrame(probeTick); }
    // a gap while the tab was hidden or the hero off screen is not a frame
    document.addEventListener('visibilitychange', function () { probe.last = 0; });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { probe.onScreen = en[en.length - 1].isIntersecting; probe.last = 0; }, { threshold: 0 }).observe(canvas);
    }

    /* After 'slow' no frame is drawn again (stopped), but the last one stays on the canvas, context kept, so the hero
       never goes dark: js/hero.js puts the photo timelapse over it and then calls obraScene.release(), and only then
       does the GPU memory go back to the page. stop() is the start budget running out: nothing was shown, free now. */
    var released = false;
    function release() {
      stopped = true;
      if (released) return;
      released = true;
      try { rtScene.dispose(); rtA.dispose(); rtB.dispose(); L.key.shadow.dispose(); renderer.dispose(); renderer.forceContextLoss(); }
      catch (e) { /* only freeing memory: nothing to show */ }
    }
    function stop() { release(); }

    /* Warm-up before obra:ready. On a first visit the first frame with the container, and again with the deck,
       stalled up to a second (shader compiles, texture uploads), and the autoplay clock (50 ms per frame at most)
       fell behind. So: compile every material, hidden parts included, for the offscreen target (in parallel where the
       GPU allows), then draw the moments that bring new parts (the container on the crane at 0.4, the glass at 0.6,
       the finished, lit house at 1) and the start frame over them, all in one task: none of them ever shows, and
       the grid's intro still starts on the page's first real frame. A failure here is the gate's 'error'. Past the
       start budget (see the gate) the hero is let go instead: no obra:ready, no frame, its GPU memory freed. */
    renderer.setRenderTarget(rtScene);
    var compiled;
    try { compiled = renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(); }
    finally { renderer.setRenderTarget(null); }
    compiled.then(function () {
      if (timedOut) { stop(); return; }
      var t = performance.now();
      [0.4, 0.6, 1].forEach(function (wp) { apply(wp, t); placeCamera(wp, 0, 0, 0); renderFrame(); });
      apply(0, t); placeCamera(0, 0, 0, 0); renderFrame();
      introStart = 0;
      if (performance.now() - startedAt > READY_TIMEOUT_MS) timeout(); // the warm-up itself ran past the budget
      if (timedOut) { stop(); return; }
      clearTimeout(startTimer);
      window.obraScene = {
        render: function (p, px, py, orbitDeg, now) {
          if (stopped) return;
          apply(p, now || performance.now()); placeCamera(p, px || 0, py || 0, orbitDeg || 0); renderFrame();
          drawn++; probeWake();
        },
        resize: resize,
        release: release,
        info: function () { return lastInfo; },
        houseRect: houseRect,
        pillarScreenPoint: pillarScreenPoint
      };
      document.dispatchEvent(new CustomEvent('obra:ready'));
    }).catch(fail);
  }

  /* ------------------------------------------------------------------ spec sheet: the 20 ft / 40 ft HQ container that morphs */
  function buildSpec(THREE, W) {
    var M = W.M, lerp = W.lerp, seg = W.seg, outExpo = W.outExpo, box = W.box;
    var canvas = specCanvas, model = document.getElementById('spec-model');
    var dimLen = document.getElementById('dim-len'), dimH = document.getElementById('dim-h'), dimName = document.getElementById('dim-name');

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    var scene = new THREE.Scene();
    scene.environment = W.makeEnv(renderer); scene.environmentIntensity = 0.8;
    var camera = new THREE.PerspectiveCamera(30, 1, 0.1, 120);
    var L = W.makeLights(scene, 1.1);
    L.rim.intensity = 0.5; L.rim.color.set(0xe3c197); L.fill.intensity = 0.2; L.fill.color.set(0xb8a48c);
    L.hemi.color.set(0x4a3a30); L.hemi.intensity = 0.7;
    var sc = L.key.shadow.camera; sc.left = -9; sc.right = 9; sc.top = 7; sc.bottom = -5; L.key.shadow.mapSize.set(1024, 1024); L.key.shadow.camera.updateProjectionMatrix();
    var shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.55 }));
    shadowPlane.rotation.x = -Math.PI / 2; shadowPlane.receiveShadow = true; scene.add(shadowPlane);

    var group = new THREE.Group(); scene.add(group);
    var parts = [];
    function clear() { parts.forEach(function (m) { group.remove(m); if (m.geometry) m.geometry.dispose(); }); parts = []; }
    function add(m) { group.add(m); parts.push(m); return m; }
    var PERIOD = 0.29, DEPTH = 0.04, CW = 2.44, hz = CW / 2;
    function rebuild(m) {
      clear();
      var Lc = lerp(6.06, 12.19, m), H = lerp(2.59, 2.90, m), hx = Lc / 2, base = 0.45;
      function wall(geo, rotY, x, z) { var w = new THREE.Mesh(geo, M.orange); w.rotation.y = rotY; w.position.set(x, base, z); w.castShadow = w.receiveShadow = true; add(w); }
      wall(W.corrugatedGeo(-hx, hx, 0, H, PERIOD, DEPTH, -hx), 0, 0, hz);
      wall(W.corrugatedGeo(-hx, hx, 0, H, PERIOD, DEPTH, -hx), Math.PI, 0, -hz);
      wall(W.corrugatedGeo(-hz, hz, 0, H, PERIOD, DEPTH, -hz), -Math.PI / 2, -hx, 0);
      wall(W.corrugatedGeo(-hz, hz, 0, H, PERIOD, DEPTH, -hz), Math.PI / 2, hx, 0);
      [-hz, hz].forEach(function (z) { add(box(Lc, 0.2, 0.12, M.steelFrame, 0, base + 0.1, z * 0.98)); add(box(Lc, 0.16, 0.12, M.steelFrame, 0, base + H - 0.08, z * 0.98)); });
      [-hx, hx].forEach(function (x) { [-hz, hz].forEach(function (z) { add(box(0.18, H, 0.18, M.steelFrame, x * 0.995, base + H / 2, z * 0.97)); }); });
      add(box(Lc, 0.08, CW, M.orangeDark, 0, base + H - 0.04, 0));
      add(box(Lc - 0.2, 0.1, CW - 0.2, M.steel, 0, base + 0.05, 0));
      [[-hx + 0.5, -hz + 0.3], [hx - 0.5, -hz + 0.3], [-hx + 0.5, hz - 0.3], [hx - 0.5, hz - 0.3]].forEach(function (c) { add(W.boxBottom(0.34, base, 0.34, M.concrete, c[0], c[1])); });
      /* openings on the front wall: a door and two or three 1 x 1 m french windows, re-laid out with the length */
      function opening(fx, w, h, y0, scale) {
        if (scale < 0.02) return;
        var g = new THREE.Group(); g.position.set(-hx + fx * Lc, base + y0 + h / 2, hz + 0.045); g.scale.set(scale, scale, 1);
        var F = 0.06;
        g.add(box(w, F, 0.08, M.steel, 0, h / 2 - F / 2, 0), box(w, F, 0.08, M.steel, 0, -h / 2 + F / 2, 0), box(F, h, 0.08, M.steel, -w / 2 + F / 2, 0, 0), box(F, h, 0.08, M.steel, w / 2 - F / 2, 0, 0));
        g.add(box(0.035, h, 0.06, M.steel, 0, 0, 0), box(w, 0.035, 0.06, M.steel, 0, 0, 0));
        var pane = new THREE.Mesh(new THREE.PlaneGeometry(w - F * 2, h - F * 2), M.glass); pane.position.z = -0.01; pane.renderOrder = 2; g.add(pane);
        add(g);
      }
      opening(lerp(0.2, 0.17, m), 1.0, 2.05, 0.15, 1);
      opening(lerp(0.55, 0.44, m), 1.0, 1.0, 0.95, 1);
      opening(lerp(0.82, 0.85, m), 1.0, 1.0, 0.95, 1);
      opening(0.645, 1.0, 1.0, 0.95, seg(m, 0.45, 0.9));
      return Lc;
    }

    // The model starts on the size the sheet shows: a visitor can choose 40 pies HQ before Three.js has arrived
    // (js/page.js switches the table at once), and the model and its labels must not then read 20 pies.
    var sheet = document.getElementById('incluye');
    var first = sheet && sheet.dataset.show === '40' ? 1 : 0;
    var cur = first, from = first, to = first, animStart = 0, ANIM = 750, built = -1, yaw = 0, visible = false, running = false, last = 0;
    function labels(m) {
      var Lc = lerp(6.06, 12.19, m), H = lerp(2.59, 2.90, m);
      dimLen.textContent = Lc.toFixed(2) + ' m'; dimH.textContent = H.toFixed(2) + ' m';
      dimName.textContent = m < 0.5 ? '20 pies' : '40 pies HQ';
    }
    labels(cur);
    /* It draws a frame only when something changes: the size toggle (a 750 ms turn), a resize, coming into view. On
       top of that a slow idle sway keeps it drawing while in view, except under reduced motion and once the hero's 3D
       has fallen back (any reason): a device too slow for the hero is too slow for that too. After a fallback the
       sway stops where it is, so the picture never jumps. */
    function frame(now) {
      if (!running) return;
      var t = Math.min(1, (now - animStart) / ANIM);
      cur = lerp(from, to, outExpo(t));
      if (Math.abs(cur - built) > 0.002 || built < 0) { rebuild(cur); built = cur; }
      var Lc = lerp(6.06, 12.19, cur), H = lerp(2.59, 2.90, cur);
      labels(cur);
      var still = reduced || fellBack;
      if (reduced) yaw = 0;
      else if (!fellBack) yaw = Math.sin(now * 0.00025) * 0.14;
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (w && h && (w !== last)) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); last = w; }
      var az = -0.62 + yaw, el = 0.3, halfV = camera.fov * 0.5 * Math.PI / 180, half = Math.atan(Math.tan(halfV) * camera.aspect);
      var r = Math.max((Lc * 1.08 + 3.6) / (2 * Math.tan(half)), (H + 2.2) / (2 * Math.tan(halfV))) * 1.45;
      var cy = 0.45 + H / 2;
      camera.position.set(r * Math.cos(el) * Math.sin(az), cy + r * Math.sin(el), r * Math.cos(el) * Math.cos(az));
      camera.lookAt(0, cy - 0.3, 0);
      renderer.render(scene, camera);
      if (t >= 1 && (still || !visible)) { running = false; return; }
      requestAnimationFrame(frame);
    }
    function start() { if (!running) { running = true; requestAnimationFrame(frame); } }
    function set(size) {
      var want = size === '40' ? 1 : 0; if (want === to) return;
      from = cur; to = want; animStart = performance.now(); if (reduced) animStart -= ANIM;
      start();
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) start(); }, { threshold: 0.05 }).observe(model);
    } else { visible = true; start(); }
    if ('ResizeObserver' in window) new ResizeObserver(function () { last = 0; start(); }).observe(canvas);
    window.obraSpec = { set: set, info: function () { return renderer.info.render; }, value: function () { return cur; } };
  }
})();
