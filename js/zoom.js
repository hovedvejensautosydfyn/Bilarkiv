/* Billedzoom: finder bilen på udvendige billeder og regner et udsnit ud, så bilerne fylder lige meget og står midt i billedet.
   Alt sker i telefonen/pc'en. Biblioteket og modellen (mappen zoom/) hentes først, når de skal bruges. Intet her må kunne stoppe en upload. */
(function () {
  'use strict';
  var BA = window.BA = window.BA || {};
  var Z = BA.zoom = {};
  var BASE = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/js\/zoom\.js.*$/, 'zoom/') : 'zoom/'; })();

  // Faste tal. Selve målet (90 %) er en indstilling (zoomPct); højden følger med (2 % lavere).
  var K = Z.K = {
    score: 0.5,          // så sikker skal genkendelsen være
    edge: 0.015,         // bilen skal have så meget luft til billedets kanter
    minW: 0.35, minH: 0.25, minArea: 0.12,   // mindre end det er det ikke "hele bilen" på et salgsbillede
    pads: [0.06, 0.10, 0.15, 0.20, 0.30],
    iou: 0.75, minHits: 5,
    spread: 0.08,        // er målingerne mere uenige end det om en kant, røres billedet ikke
    sureScore: 0.9, sureSpread: 0.033,       // så sikre og enige målinger behøver ikke luft-prøven (modellen "klæber" somme tider til kanten på det færdige udsnit)
    keep: 0.97,          // fylder udsnittet så meget af billedet, gøres intet
    minCrop: 0.40,       // mindre udsnit end det er ikke et normalt salgsbillede
    tow: 0.03, towAspect: 1.45,              // for- og bagbilleder: lidt ekstra luft forneden (trækkrog)
    proof: 0.012         // på det færdige udsnit skal bilen stadig have så meget luft
  };

  function iou(a, b) {
    var x = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)), y = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    var i = x * y, u = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - i;
    return u > 0 ? i / u : 0;
  }
  function median(list) { var s = list.slice().sort(function (a, b) { return a - b; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /** Boks og luft som brøkdele af billedet (0-1). Giver udsnittet { x, y, w, h } med samme format som billedet, eller null (rør ikke billedet). */
  Z.cropFor = function (box, pct, aspect) {
    var p = clamp((Number(pct) || 90) / 100, 0.5, 0.97);
    var bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    var top = box.y0, bot = box.y1;
    if (bw * aspect / bh < K.towAspect) { bot = Math.min(1, bot + K.tow * bh); bh = bot - top; }
    var cx = (box.x0 + box.x1) / 2, cy = (top + bot) / 2;
    var want = Math.max(bw / p, bh / (p - 0.02));
    var least = Math.max(bw / Math.min(0.98, p + 0.04), bh / Math.min(0.97, p + 0.02));   // tættere på end det må bilen aldrig komme
    var room = 2 * Math.min(cx, 1 - cx, cy, 1 - cy);                                       // største udsnit, der kan være centreret om bilen
    var s = want <= room ? want : Math.max(least, Math.min(want, room));
    if (s >= K.keep || s < K.minCrop) return null;
    var x = clamp(cx - s / 2, 0, 1 - s), y = clamp(cy - s / 2, 0, 1 - s);
    if (x > box.x0 - 0.005 || y > box.y0 - 0.005 || x + s < box.x1 + 0.005 || y + s < box.y1 + 0.005) return null;
    return { x: x, y: y, w: s, h: s };
  };

  Z.cropText = function (c) { return [c.x, c.y, c.w, c.h].map(function (n) { return (Math.round(n * 1e5) / 1e5).toString(); }).join(','); };
  Z.parseCrop = function (t) {
    var n = String(t || '').split(',').map(Number);
    if (n.length !== 4 || n.some(function (v) { return !isFinite(v) || v < 0 || v > 1; }) || !(n[2] > 0.05 && n[3] > 0.05) || n[0] + n[2] > 1.001 || n[1] + n[3] > 1.001) return null;
    return { x: n[0], y: n[1], w: n[2], h: n[3] };
  };

  // ---------------------------------------------------------------------------
  // Genkendelsen
  // ---------------------------------------------------------------------------
  var engine = null, loaded = null;
  function script(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = function () { s.remove(); reject(new Error('Genkendelsen kunne ikke hentes.')); };
      document.head.appendChild(s);
    });
  }
  /** Modellens filer hentes én ad gangen (bibliotekets egen måde henter alle på én gang og læser dem først bagefter; det kan sætte sig fast). */
  function modelFiles() {
    var root = BASE + 'model/', get = function (f) { return fetch(root + f).then(function (r) { if (!r.ok) throw new Error('Genkendelsen kunne ikke hentes.'); return r; }); };
    return get('model.json').then(function (r) { return r.json(); }).then(function (m) {
      var specs = [], paths = [], parts = [];
      m.weightsManifest.forEach(function (g) { specs = specs.concat(g.weights); paths = paths.concat(g.paths); });
      return paths.reduce(function (p, f) {
        return p.then(function () { return get(f); }).then(function (r) { return r.arrayBuffer(); }).then(function (b) { parts.push(new Uint8Array(b)); });
      }, Promise.resolve()).then(function () {
        var all = new Uint8Array(parts.reduce(function (s, x) { return s + x.length; }, 0)), at = 0;
        parts.forEach(function (x) { all.set(x, at); at += x.length; });
        return { modelTopology: m.modelTopology, weightSpecs: specs, weightData: all.buffer };
      });
    });
  }
  /** Henter bibliotek og model (kun første gang). Kører kun på telefonens grafikdel: uden den ville det tage for lang tid. */
  Z.load = function () {
    if (engine) return engine;
    var mine = engine = Promise.resolve().then(function () {
      if (Z.fakeDetect) return Z.fakeDetect;   // kun til tests
      // Alt hentes FØRST; grafikdelen sættes op bagefter, så den ikke kan gå tabt under en lang hentning
      return limit((window.tf && window.tf.setBackend ? Promise.resolve() : script(BASE + 'tf.min.js')).then(function () { return window.cocoSsd ? null : script(BASE + 'coco-ssd.min.js'); }).then(modelFiles), Z.LOAD_MS)
        .then(function (files) { return limit(start(files), Z.START_MS); });
    });
    mine.then(null, function (er) {
      if (engine === mine) engine = null;      // næste forsøg begynder forfra
      if (er && (er.lost || er.timeout)) recover();
    });
    return mine;
  };
  Z.LOAD_MS = 180000; Z.START_MS = 40000; Z.ANALYSE_MS = 20000;
  function limit(p, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { var er = new Error('Genkendelsen svarede ikke. Prøv igen.'); er.timeout = true; reject(er); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (er) { clearTimeout(t); reject(er); });
    });
  }
  // Telefonen kan tage grafikforbindelsen, fx når appen har ligget i baggrunden. Så svarer biblioteket uden fejl "ingenting": det skal opdages.
  function check() { if (Z.contextLost()) { var er = new Error('Grafikforbindelsen blev tabt.'); er.lost = true; throw er; } }
  function start(files) {
    return Promise.resolve().then(function () { return window.tf.setBackend('webgl'); })
      .then(function (ok) { if (!ok) { var er = new Error('Genkendelsen kan ikke køre på denne enhed.'); er.device = true; throw er; } return window.tf.ready(); })
      .then(function () {
        if (Z.contextLost()) { recover(); return window.tf.setBackend('webgl').then(function () { return window.tf.ready(); }); }
      })
      .then(function () { check(); return window.cocoSsd.load({ base: 'mobilenet_v2', modelUrl: { load: function () { return Promise.resolve(files); } } }); })
      .then(function (model) {
        loaded = model; check();
        return function (canvas) {
          return Promise.resolve().then(function () { check(); return model.detect(canvas, 20, K.score); }).then(function (list) {
            check();
            return list.map(function (d) { return { cls: d.class, score: d.score, x0: d.bbox[0] / canvas.width, y0: d.bbox[1] / canvas.height, x1: (d.bbox[0] + d.bbox[2]) / canvas.width, y1: (d.bbox[1] + d.bbox[3]) / canvas.height }; });
          });
        };
      });
  }
  Z.reset = function () { engine = null; };
  Z.contextLost = function () { try { return window.tf.backend().gpgpu.gl.isContextLost(); } catch (e) { return false; } };
  /** Laver grafikdelen helt forfra efter en tabt forbindelse. */
  function recover() {
    try { if (loaded) loaded.dispose(); } catch (e0) { /* forbindelsen er væk */ }
    loaded = null;
    try {
      var make = window.tf.findBackendFactory('webgl');
      try { window.tf.removeBackend('webgl'); } catch (e) { /* den tabte forbindelse kan ikke altid ryddes pænt op */ }
      if (!window.tf.findBackendFactory('webgl')) window.tf.registerBackend('webgl', make, 2);
    } catch (e2) { /* load() melder fejlen */ }
  }

  function canvasOf(src, sw, sh, r, max, flip) {
    var pw = r.w * sw, ph = r.h * sh, k = Math.min(1, max / Math.max(pw, ph));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(pw * k)); c.height = Math.max(1, Math.round(ph * k));
    var g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // gennemsigtige PNG'er får hvid baggrund som i resten af appen
    if (flip) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(src, r.x * sw, r.y * sh, pw, ph, 0, 0, c.width, c.height);
    return c;
  }
  function drop(c) { c.width = c.height = 0; }   // giver hukommelsen tilbage med det samme (iPhone)
  function vehicles(list) { return list.filter(function (d) { return (d.cls === 'car' || d.cls === 'truck' || d.cls === 'bus') && d.score >= K.score; }); }

  /**
   * Finder udsnittet. src: billede eller canvas. Giver { crop, box, why }: crop er null, hvis billedet ikke skal røres (why siger hvorfor).
   */
  Z.analyse = function (src, pct, shouldStop) {
    return analyse(src, pct, shouldStop).then(null, function (er) {
      if (!er || !er.lost) throw er;
      engine = null; recover();
      return analyse(src, pct, shouldStop).then(null, function (er2) { if (er2 && er2.lost) { engine = null; recover(); } throw er2; });
    });
  };
  function analyse(src, pct, shouldStop) {
    var W = src.naturalWidth || src.width, H = src.naturalHeight || src.height, aspect = W / H;
    var no = function (why, box) { return { crop: null, box: box || null, why: why }; };
    if (W <= H) return Promise.resolve(no('på højkant'));
    var base = null, detect;
    function biggest(list, flip) {
      var v = vehicles(list).map(function (d) { return flip ? { x0: 1 - d.x1, x1: 1 - d.x0, y0: d.y0, y1: d.y1, score: d.score } : d; });
      return v.sort(function (a, b) { return (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0); })[0] || null;
    }
    function atEdge(b) { return b.x0 < K.edge || b.y0 < K.edge || b.x1 > 1 - K.edge || b.y1 > 1 - K.edge; }
    return Z.load().then(function (d) {
      var t0 = Date.now();
      // Siden får luft mellem hver genkendelse (så uploads og skærm ikke låses), og her kan der stoppes, hvis det tager for lang tid, eller en upload venter
      detect = function (c) {
        return new Promise(function (r) { setTimeout(r, 0); }).then(function () {
          var er;
          if (Date.now() - t0 > Z.ANALYSE_MS) { er = new Error('Det tog for lang tid.'); er.timeout = true; throw er; }
          if (shouldStop && shouldStop()) { er = new Error('Venter på uploads.'); er.stop = true; throw er; }
          return d(c);
        });
      };
      base = canvasOf(src, W, H, { x: 0, y: 0, w: 1, h: 1 }, 1200);
      return detect(base);
    }).then(function (list) {
      var b = biggest(list, false);
      if (!b || !atEdge(b)) return b;
      // Går boksen ud over kanten, ses der efter én gang til på det spejlvendte billede (den ene måling kan være skæv). Prøven til sidst afgør det.
      var fl = canvasOf(base, base.width, base.height, { x: 0, y: 0, w: 1, h: 1 }, 1200, true);
      return detect(fl).then(function (l2) { drop(fl); var b2 = biggest(l2, true); return b2 && !atEdge(b2) && iou(b, b2) > 0.7 ? b2 : b; }, function (e) { drop(fl); throw e; });
    }).then(function (b) {
      if (!b) return no('ingen bil fundet');
      if (b.x1 - b.x0 < K.minW || b.y1 - b.y0 < K.minH || (b.x1 - b.x0) * (b.y1 - b.y0) < K.minArea) return no('bilen fylder for lidt', b);
      if (atEdge(b)) return no('bilen går ud over kanten', b);
      var jobs = [];
      K.pads.forEach(function (p) { [false, true].forEach(function (f) { jobs.push({ p: p, f: f }); }); });
      var hits = [];
      return jobs.reduce(function (pr, j) {
        return pr.then(function () {
          var px = j.p * (b.x1 - b.x0), py = j.p * (b.y1 - b.y0);
          var r = { x: Math.max(0, b.x0 - px), y: Math.max(0, b.y0 - py) };
          r.w = Math.min(1, b.x1 + px) - r.x; r.h = Math.min(1, b.y1 + py) - r.y;
          var c = canvasOf(base, base.width, base.height, r, 800, j.f);
          return detect(c).then(function (l) {
            drop(c);
            var best = null, bi = 0;
            vehicles(l).forEach(function (d) {
              var x0 = j.f ? 1 - d.x1 : d.x0, x1 = j.f ? 1 - d.x0 : d.x1;
              var m = { x0: r.x + x0 * r.w, x1: r.x + x1 * r.w, y0: r.y + d.y0 * r.h, y1: r.y + d.y1 * r.h, score: d.score }, q = iou(m, b);
              if (q > bi) { bi = q; best = m; }
            });
            if (best && bi > K.iou) hits.push(best);
          }, function (e) { drop(c); throw e; });
        });
      }, Promise.resolve()).then(function () {
        if (hits.length < K.minHits) return no('målingerne er ikke enige', b);
        var box = {}, dev = 0, sc = median(hits.map(function (h) { return h.score; }));
        ['x0', 'y0', 'x1', 'y1'].forEach(function (k) {
          var v = hits.map(function (h) { return h[k]; }).sort(function (a, c) { return a - c; });
          box[k] = median(v);
          dev = Math.max(dev, v[v.length - 2] - v[1]);   // spredningen uden den yderste måling i hver ende
        });
        var sure = hits.length >= 8 && sc >= K.sureScore && dev <= K.sureSpread;
        if (dev > K.spread) return no('målingerne er ikke enige', box);
        var crop = Z.cropFor(box, pct, aspect);
        if (!crop) return no('fylder allerede nok', box);
        // Prøven: på det færdige udsnit skal hele bilen stadig kunne findes, samme sted og med luft omkring. Tre varianter, mindst to skal bestå.
        var want = { x0: (box.x0 - crop.x) / crop.w, x1: (box.x1 - crop.x) / crop.w, y0: (box.y0 - crop.y) / crop.h, y1: (box.y1 - crop.y) / crop.h };
        var seen = 0, pass = 0;
        return [{ m: 1000 }, { m: 1000, f: true }, { m: 640 }].reduce(function (pr, t) {
          return pr.then(function () {
            var c = canvasOf(base, base.width, base.height, crop, t.m, t.f);
            return detect(c).then(function (l) {
              drop(c);
              var v = vehicles(l).map(function (d) { var m = t.f ? { x0: 1 - d.x1, x1: 1 - d.x0, y0: d.y0, y1: d.y1 } : d; return { d: m, q: iou(m, want) }; }).sort(function (a, b2) { return b2.q - a.q; })[0];
              if (!v || v.q < 0.8) return;
              seen++;
              if (v.d.x0 >= K.proof && v.d.y0 >= K.proof && v.d.x1 <= 1 - K.proof && v.d.y1 <= 1 - K.proof) pass++;
            }, function (e) { drop(c); throw e; });
          });
        }, Promise.resolve()).then(function () {
          if (seen < 2) return no('prøven fandt ikke bilen igen', box);
          if (pass < 2 && !sure) return no('for lidt luft på prøven', box);
          return { crop: crop, box: box, why: '', hits: hits.length, dev: dev, score: sc };
        });
      });
    }).then(function (r) { if (base) drop(base); return r; }, function (e) { if (base) drop(base); throw e; });
  }

  /** Tegner udsnittet fra billedet (højst maxSide px på den lange led). Beskærer FØR nedskalering, så kvaliteten bevares. */
  Z.render = function (src, crop, maxSide) {
    var W = src.naturalWidth || src.width, H = src.naturalHeight || src.height;
    return canvasOf(src, W, H, crop, maxSide);
  };
})();
