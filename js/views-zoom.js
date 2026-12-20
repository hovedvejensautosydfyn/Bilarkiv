/* Billedzoom på skærmen: "Brug original" / "Brug zoomet" / "Ret udsnit" i billedvisningen og "Zoom billeder" på bilen. Genkendelsen ligger i zoom.js. */
(function () {
  'use strict';
  var BA = window.BA, U = BA.u, $ = U.$, esc = U.esc, A = BA.api, IMG = BA.img, Z = BA.zoom;

  function usable(p) { return p.kind === 'photo' && !p.parent && !p.needsConvert && BA.up.zoomServer(); }
  function send(id, p, by, replace) { return A.call('zoomPhoto', { id: id, data: p.data, thumb: p.thumb, crop: p.crop, by: by, replace: !!replace }, { timeout: 175000 }).then(function (res) { BA.store.applyUpload(res); return res; }); }
  function toggle(id, on) { return A.call('zoomPhoto', { id: id, on: on }, { timeout: 60000 }).then(function (res) { BA.store.applyUpload(res); return res; }); }

  // ---------- knapper i billedvisningen ----------
  BA.zoomButtons = function (p) {
    if (!usable(p)) return '';
    return (p.crop ? '<button type="button" class="btn small" data-lb="' + (p.zoomOn ? 'zoom-off' : 'zoom-on') + '">' + (p.zoomOn ? 'Brug original' : 'Brug zoomet') + '</button>' : '') +
      '<button type="button" class="btn small" data-lb="zoom-edit">Ret udsnit</button>';
  };
  BA.zoomAct = function (act, p, btn, redraw) {
    if (act === 'zoom-off' || act === 'zoom-on') {
      btn.disabled = true;
      toggle(p.id, act === 'zoom-on').then(function () { BA.toast(act === 'zoom-on' ? 'Det zoomede billede bruges.' : 'Originalen bruges.'); redraw(); },
        function (er) { btn.disabled = false; BA.toast(er.message, { long: true }); });
      return true;
    }
    if (act === 'zoom-edit') { edit(p, redraw); return true; }
    return false;
  };

  // ---------- ret udsnit ----------
  function edit(p, done) {
    var el = document.createElement('div');
    el.className = 'ze'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Ret udsnit');
    el.innerHTML = '<div class="bar"><b>Ret udsnit</b><div class="row"><button type="button" class="btn small" data-ze="close">Annullér</button><button type="button" class="btn small primary" data-ze="save" disabled>Gem</button></div></div>' +
      '<div class="wrap"><div class="muted" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center"><span class="spin"></span></div></div>' +
      '<div class="bar bottom"><button type="button" class="btn small" data-ze="out" aria-label="Zoom ud" disabled>−</button><button type="button" class="btn small" data-ze="in" aria-label="Zoom ind" disabled>+</button>' +
      '<button type="button" class="btn small" data-ze="auto" disabled>Find bilen</button><button type="button" class="btn small" data-ze="all" disabled>Hele billedet</button></div>' +
      '<div class="small" style="text-align:center;padding:0 12px 10px;color:#ccc">Træk for at flytte. Knib (eller brug musehjulet) for at zoome.</div>';
    document.body.appendChild(el);
    var wrap = $('.wrap', el), frame = null, pic = null, img = null, aspect = 4 / 3, closed = false, busy = false, finding = false, url = '';
    var prevFocus = document.activeElement;
    var c = Z.parseCrop(p.crop) || { x: 0, y: 0, w: 1, h: 1 };
    if (p.crop && !p.zoomOn) c = { x: 0, y: 0, w: 1, h: 1 };   // originalen vises nu: start fra hele billedet
    if (Math.abs(c.w - c.h) > 0.002) c.h = c.w = Math.max(c.w, c.h);
    fix();

    function fix() {
      c.w = c.h = Math.max(0.25, Math.min(1, c.w));
      c.x = Math.max(0, Math.min(1 - c.w, c.x)); c.y = Math.max(0, Math.min(1 - c.h, c.y));
    }
    function draw() {
      if (!frame) return;
      var W = wrap.clientWidth, H = wrap.clientHeight, w = Math.min(W, H * aspect), h = w / aspect;
      frame.style.width = w + 'px'; frame.style.height = h + 'px'; frame.style.left = (W - w) / 2 + 'px'; frame.style.top = (H - h) / 2 + 'px';
      pic.style.width = w / c.w + 'px'; pic.style.height = h / c.h + 'px'; pic.style.left = -c.x * w / c.w + 'px'; pic.style.top = -c.y * h / c.h + 'px';
    }
    /** Zoom, så punktet (fx,fy: 0-1 i rammen) bliver stående. */
    function zoomAt(f, fx, fy) {
      var w = Math.max(0.25, Math.min(1, c.w * f)), px = c.x + fx * c.w, py = c.y + fy * c.h;
      c.x = px - fx * w; c.y = py - fy * w; c.w = c.h = w; fix(); draw();
    }
    function close() {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', draw); window.removeEventListener('hashchange', close);
      if (url) URL.revokeObjectURL(url);
      el.remove();
      if (prevFocus && prevFocus.focus && document.contains(prevFocus)) { try { prevFocus.focus(); } catch (e) { /* ingen */ } }
    }
    function onKey(e) {
      var step = 0.02 * c.w, k = e.key;
      if (k === 'Escape') { e.stopPropagation(); e.preventDefault(); if (!busy || finding) close(); return; }
      if (k === 'Tab') {
        var f = U.$$('button, .frame', el).filter(function (x) { return !x.disabled; });
        var first = f[0], last = f[f.length - 1];
        if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (!frame || busy) return;
      if (k === 'ArrowLeft') c.x -= step; else if (k === 'ArrowRight') c.x += step; else if (k === 'ArrowUp') c.y -= step; else if (k === 'ArrowDown') c.y += step;
      else if (k === '+' || k === '=') { zoomAt(0.95, 0.5, 0.5); e.stopPropagation(); e.preventDefault(); return; }
      else if (k === '-') { zoomAt(1 / 0.95, 0.5, 0.5); e.stopPropagation(); e.preventDefault(); return; }
      else return;
      e.stopPropagation(); e.preventDefault(); fix(); draw();
    }
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', draw); window.addEventListener('hashchange', close);

    function lock(on) { busy = on; finding = false; U.$$('[data-ze]', el).forEach(function (b) { b.disabled = on; }); }
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ze]'); if (!b) return;
      var a = b.getAttribute('data-ze');
      if (a === 'close') { if (!busy || finding) close(); return; }
      if (!img || busy) return;
      if (a === 'in') zoomAt(0.95, 0.5, 0.5);
      else if (a === 'out') zoomAt(1 / 0.95, 0.5, 0.5);
      else if (a === 'all') { c = { x: 0, y: 0, w: 1, h: 1 }; draw(); }
      else if (a === 'auto') {
        lock(true); finding = true; $('[data-ze=close]', el).disabled = false; BA.toast('Finder bilen …', { ms: 30000 });
        IMG.oneAtATime(function () { return Z.analyse(img, BA.up.zoomPct(), function () { return closed; }); }).then(function (r) {
          if (closed) return;
          lock(false);
          if (r.crop) { c = { x: r.crop.x, y: r.crop.y, w: r.crop.w, h: r.crop.h }; draw(); BA.toast('Bilen er fundet. Ret til, og tryk Gem.'); }
          else BA.toast('Intet forslag: ' + r.why + '. Du kan selv trække og zoome.', { long: true });
        }, function () { if (closed) return; lock(false); BA.toast('Genkendelsen kunne ikke køre her. Du kan selv trække og zoome.', { long: true }); });
      } else if (a === 'save') {
        lock(true);
        var job;
        if (c.w >= 0.995) job = p.crop && p.zoomOn ? toggle(p.id, false) : Promise.resolve();
        else job = IMG.oneAtATime(function () { return IMG.cropped(img, c); }).then(function (q) { return send(p.id, q, 'hand', true); });
        job.then(function () { BA.toast(c.w >= 0.995 ? 'Hele billedet bruges.' : 'Udsnittet er gemt. Originalen er også gemt.'); close(); done(); },
          function (er) { if (closed) return; lock(false); BA.toast('Blev ikke gemt: ' + er.message, { long: true }); });
      }
    });

    IMG.file(p.id, true).then(function (f) { url = URL.createObjectURL(f.blob); return IMG.open(new File([f.blob], f.name, { type: f.mime })); }).then(function (im) {
      if (closed) return;
      img = im; aspect = im.naturalWidth / im.naturalHeight;
      wrap.innerHTML = '<div class="frame" tabindex="0" aria-label="Billedet. Piletaster flytter, plus og minus zoomer"><img alt=""><i class="v"></i><i class="h"></i></div>';
      frame = $('.frame', wrap); pic = $('img', frame); pic.src = url;
      lock(false); draw(); bindPointers(); frame.focus();
    }).catch(function (er) { if (!closed) { wrap.innerHTML = '<div style="padding:20px;text-align:center">' + esc((er && er.message) || 'Originalen kunne ikke hentes.') + '</div>'; } });

    function bindPointers() {
      var pts = {}, last = null;
      function ids() { return Object.keys(pts); }
      function mid() {
        var k = ids(), r = frame.getBoundingClientRect();
        if (k.length === 1) return { x: pts[k[0]].x - r.left, y: pts[k[0]].y - r.top, d: 0, n: 1, W: r.width, H: r.height };
        var a = pts[k[0]], b = pts[k[1]];
        return { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top, d: Math.hypot(a.x - b.x, a.y - b.y), n: 2, W: r.width, H: r.height };
      }
      frame.addEventListener('pointerdown', function (e) {
        if (busy || ids().length >= 2) return;
        pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        try { frame.setPointerCapture(e.pointerId); } catch (err) { /* ingen */ }
        last = mid(); e.preventDefault(); frame.focus();
      });
      frame.addEventListener('pointermove', function (e) {
        if (!pts[e.pointerId] || busy) return;
        pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        var m = mid();
        if (last && last.n === m.n) {
          c.x -= (m.x - last.x) / m.W * c.w; c.y -= (m.y - last.y) / m.H * c.h;
          if (m.n === 2 && last.d > 10 && m.d > 10) zoomAt(last.d / m.d, m.x / m.W, m.y / m.H); else { fix(); draw(); }
        }
        last = m;
      });
      function up(e) { delete pts[e.pointerId]; last = ids().length ? mid() : null; }
      frame.addEventListener('pointerup', up); frame.addEventListener('pointercancel', up);
      frame.addEventListener('wheel', function (e) {
        e.preventDefault(); if (busy) return;
        var r = frame.getBoundingClientRect();
        zoomAt(e.deltaY < 0 ? 0.95 : 1 / 0.95, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      }, { passive: false });
    }
  }
  BA.zoomEdit = edit;

  // ---------- Zoom billeder på bilen ----------
  function near(a, b) { return a && b && Math.abs(a.x - b.x) < 0.012 && Math.abs(a.y - b.y) < 0.012 && Math.abs(a.w - b.w) < 0.012; }
  BA.zoomCar = function (car) {
    var photos = BA.photosOf(car.id).filter(usable).filter(function (p) { return BA.up.isCover(car.id, p.id); });   // kun forsidebilledet
    if (!photos.length) { BA.toast('Der er intet forsidebillede at zoome.'); return; }
    var stop = false, saving = false, scanning = true, found = [], left = [], failed = [];
    var api = BA.modal('Zoom forsidebillede', '<p id="zc-msg" role="status" style="margin:0 0 8px">Gør klar …</p><div id="zc-list"></div><div class="actions"><button type="button" class="btn" data-cancel>Annullér</button><button type="button" class="btn primary" data-go disabled>Gem</button></div>', function (box, close) {
      $('[data-cancel]', box).onclick = function () { stop = true; close(); };
      $('[data-go]', box).onclick = save;
    }, { sticky: true, onClose: function () { stop = true; } });
    var box = api.box, msg = $('#zc-msg', box), listEl = $('#zc-list', box), go = $('[data-go]', box);

    function small(src, crop) { return Z.render(src, crop || { x: 0, y: 0, w: 1, h: 1 }, 420); }
    function count() {
      var n = found.filter(function (x) { return x.cb && x.cb.checked; }).length;
      go.disabled = saving || scanning || !n; go.textContent = n ? 'Gem ' + n + (n === 1 ? ' billede' : ' billeder') : 'Gem';
    }
    function row(x) {
      var lab = document.createElement('label');
      lab.className = 'zrow';
      lab.innerHTML = '<span><input type="checkbox"' + (x.p.crop ? '' : ' checked') + '> ' + esc(x.p.name) + (x.p.crop ? ' <span class="cap">(' + (x.p.zoomOn ? (x.p.zoomBy === 'hand' ? 'du har selv rettet udsnittet' : 'er allerede zoomet') : 'du har valgt originalen') + ')</span>' : '') + '</span><span class="pair"></span><span class="cap pair"><span>Før</span><span>Efter</span></span>';
      var pair = $('.pair', lab); pair.appendChild(x.before); pair.appendChild(x.after);
      x.cb = $('input', lab); x.cb.onchange = count;
      listEl.appendChild(lab);
    }
    function one(i) {
      if (stop) return Promise.resolve();
      if (i >= photos.length) return Promise.resolve();
      msg.textContent = 'Ser på billede ' + (i + 1) + ' af ' + photos.length + ' …';
      var p = photos[i];
      return IMG.file(p.id, true).then(function (f) {
        if (stop) return;
        return IMG.oneAtATime(function () {
          return IMG.open(new File([f.blob], f.name, { type: f.mime })).then(function (img) {
            return Z.analyse(img, BA.up.zoomPct(), function () { return stop; }).then(function (r) {
              if (!r.crop) { left.push(p.name + ': ' + r.why); return; }
              if (p.crop && p.zoomOn && near(Z.parseCrop(p.crop), r.crop)) { left.push(p.name + ': er allerede zoomet'); return; }
              var x = { p: p, before: small(img), after: small(img, r.crop) };
              return IMG.cropped(img, r.crop).then(function (q) { x.q = q; found.push(x); });
            });
          });
        });
      }).then(function () { }, function (er) { if (er && (er.code === 'AUTH' || er.lost)) throw er.lost ? new Error('Genkendelsen gik i stå. Luk appen helt, åbn den igen, og prøv igen.') : er; failed.push(p.name); }).then(function () { var x = found[found.length - 1]; if (x && !x.cb && !stop) { row(x); count(); } return one(i + 1); });
    }
    function rest() {
      return (left.length ? '<details style="margin-top:10px"><summary>' + left.length + (left.length === 1 ? ' billede røres ikke' : ' billeder røres ikke') + '</summary><div class="cap small muted">' + left.map(esc).join('<br>') + '</div></details>' : '') +
        (failed.length ? '<p class="neg small" style="margin:8px 0 0">Kunne ikke læses: ' + failed.map(esc).join(', ') + '</p>' : '');
    }
    Z.load().then(function () { return one(0); }, function () { throw new Error('Genkendelsen kunne ikke hentes eller køre på denne enhed. Tjek nettet, og prøv igen.'); }).then(function () {
      if (stop) return;
      scanning = false;
      msg.textContent = found.length ? 'Fjern fluebenet ved dem, der ikke skal ændres. Intet er gemt endnu, og originalerne beholdes altid.' : 'Ingen billeder skal zoomes.';
      var tail = document.createElement('div'); tail.innerHTML = rest(); listEl.appendChild(tail);
      count();
    }).catch(function (er) { msg.textContent = er.message || 'Noget gik galt.'; });

    function save() {
      var todo = found.filter(function (x) { return x.cb && x.cb.checked; }), bad = [], n = 0;
      if (!todo.length || saving) return;
      saving = true; go.disabled = true;
      found.forEach(function (x) { x.cb.disabled = true; });
      (function step() {
        if (stop || !todo.length) {
          var ok = n - bad.length;
          if (!stop) api.close();
          BA.toast(ok + (ok === 1 ? ' billede' : ' billeder') + ' zoomet.' + (bad.length ? ' Ikke gemt: ' + bad.join(', ') + '. Tryk “Zoom forsidebillede” igen.' : ''), { long: true });
          return;
        }
        var x = todo.shift(); n++;
        msg.textContent = 'Gemmer ' + n + ' af ' + (n + todo.length) + ' …';
        send(x.p.id, x.q, 'auto', true).then(step, function () { bad.push(x.p.name); step(); });
      })();
    }
  };
})();
