/* Bilag – lille app, der sender et bilag til e-conomic og samtidig gemmer udgiften (uden moms) og timerne i Bilarkiv.
 *
 * Intet må gå tabt eller ske to gange:
 *  - Hvert bilag får et fast id i telefonen og gemmes i telefonens lager (IndexedDB), FØR det sendes. Først når serveren siger
 *    "sendt", fjernes det. Dårligt net = det bliver liggende og sendes igen (samme id, så serveren ved, det er det samme bilag).
 *  - Appen viser kun "sendt", når serveren har svaret mail: 'sent'.
 *  - Egen nøgle og eget lager (bg.* og databasen "bilag-app"), så Bilarkiv-appen på samme adresse ikke kommer i klemme.
 */
(function () {
  'use strict';
  var LS = { key: 'bg.key', server: 'bg.server', person: 'bg.person', state: 'bg.state' };
  var MAX_BYTES = 9000000, MIN_BYTES = 20000, MAX_PAGES = 12, MAX_SIDE = 2000;
  /** Bilarkivs server (samme adresse som kundesiden i b/kunde.js – ikke en hemmelighed: serveren afviser alt uden en gyldig nøgle). */
  var DEFAULT_SERVER = 'https://script.google.com/macros/s/AKfycbyBXvB72otb7yfawNry7eVIyERRLhaTwq6An9Y2_d9kSPgCWDTMMHWIJde8ZBrxjqNsnA/exec';
  var SERVER_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
  var $ = function (s) { return document.querySelector(s); };
  var S = { cars: [], bilag: [], ready: true, carId: null, carInfo: null, carErr: '', pages: [], pdf: null, tab: 'bilag', busy: false, queue: [], online: true };

  // ---------- små hjælpere ----------
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* intet lager */ } }
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kr(n) { return n == null || n === '' ? '–' : Number(n).toLocaleString('da-DK', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' kr'; }
  function hrs(n) { return Number(n).toLocaleString('da-DK', { maximumFractionDigits: 2 }) + ' t'; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function fmtDate(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? +m[3] + '/' + +m[2] + '-' + m[1].slice(2) : ''; }
  function newId() { var a = new Uint8Array(16), c = 'abcdefghijklmnopqrstuvwxyz0123456789', s = ''; crypto.getRandomValues(a); for (var i = 0; i < 16; i++) s += c[a[i] % 36]; return s; }
  /** Dansk beløb: "1.250,50" -> 1250.5. Tom = null. Ugyldigt = NaN. */
  function parseNum(v) {
    var s = String(v == null ? '' : v).replace(/\s|kr\.?/gi, '');
    if (!s) return null;
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(parseFloat(s) * 100) / 100 : NaN;
  }
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 4000); }
  function b64(bytes) { var s = '', CH = 0x8000; for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH)); return btoa(s); }
  function deviceName() { var ua = navigator.userAgent; return 'Bilag-app (' + (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'pc') + ')'; }

  // ---------- lager til køen (IndexedDB) ----------
  var dbP = null;
  function db() {
    if (dbP) return dbP;
    dbP = new Promise(function (resolve) {
      try {
        var r = indexedDB.open('bilag-app', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('q', { keyPath: 'id' }); };
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = r.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
    return dbP;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      if (!d) return false;
      return new Promise(function (resolve) {
        try {
          var t = d.transaction('q', mode), st = t.objectStore('q'), out = fn(st);
          t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : true); };
          t.onerror = t.onabort = function () { resolve(false); };
        } catch (e) { dbP = null; resolve(false); }   // forbindelsen døde (kendt på iPhone): åbn igen næste gang
      });
    });
  }
  function qPut(e) { return tx('readwrite', function (st) { st.put(e); }); }
  function qDel(id) { return tx('readwrite', function (st) { st.delete(id); }); }
  function qAll() { return tx('readonly', function (st) { return st.getAll(); }).then(function (r) { return Array.isArray(r) ? r : []; }); }

  // ---------- server ----------
  function apiErr(msg, code) { var e = new Error(msg); e.code = code; return e; }
  function call(fn, arg, timeout) {
    var url = store.get(LS.server);
    if (!url) return Promise.reject(apiErr('Appen kender ikke serveren.', 'SETUP'));
    var key = fn === 'pair' ? '' : store.get(LS.key) || '';
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, timeout || 45000);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: fn, args: arg === undefined ? [] : [arg], key: key }),
      redirect: 'follow', cache: 'no-store', credentials: 'omit', signal: ctrl.signal })
      .then(function (res) { return res.text(); })
      .then(function (text) {
        clearTimeout(timer); setOnline(true);
        var j = null; try { j = JSON.parse(text); } catch (e) { j = null; }
        if (!j || typeof j.ok !== 'boolean') throw apiErr('Serveren svarede ikke som forventet. Prøv igen om lidt.', 'BUSY');
        if (j.ok) return j.data;
        var err = apiErr(String(j.error || 'Noget gik galt.'), String(j.code || 'SERVER'));
        // Et sent svar på en GAMMEL nøgle må ikke slette en ny, og login-siden må ikke tegnes om, mens koden tastes
        var cur = store.get(LS.key) || '';
        if (err.code === 'AUTH' && fn !== 'pair' && (cur === key || !cur)) { if ($('#app').hidden) store.del(LS.key); else lostLogin(err.message); }
        throw err;
      }, function (err) {
        clearTimeout(timer);
        if (err && typeof err.code === 'string') throw err;   // browserens afbrydelse (AbortError) har tallet 20 og skal blive til NET
        setOnline(false);
        throw apiErr(err && err.name === 'AbortError' ? 'Serveren svarer ikke lige nu.' : 'Ingen forbindelse.', 'NET');
      });
  }
  function temporary(err) { return ['NET', 'BUSY', 'SERVER', 'SETUP'].indexOf(err && err.code) >= 0; }
  function setOnline(v) { S.online = v; var n = $('#net'); n.textContent = v ? '' : 'Ingen forbindelse'; n.className = 'net' + (v ? '' : ' bad'); }

  // ---------- login ----------
  function showLogin(msg) {
    $('#login').hidden = false; $('#app').hidden = true;
    var h = new URLSearchParams(location.hash.slice(1));
    if (h.get('kode')) $('#lg-code').value = h.get('kode');
    $('#lg-server').value = h.get('server') || store.get(LS.server) || DEFAULT_SERVER;
    $('#lg-msg').textContent = msg || '';
    // iPhone: en almindelig Safari-fane har ANDET lager end hjemmeskærm-appen. Parres fanen, er koden brugt, og appen på hjemmeskærmen står uden.
    var standalone = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    var ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);   // iPad melder sig som Mac
    $('#lg-tab').hidden = standalone || !ios;
  }
  function lostLogin(msg) { store.del(LS.key); showLogin(msg); }
  // Hele linket fra nyKodeBilag kan indsættes i kodefeltet: så udfyldes koden (og evt. serverens adresse) af sig selv.
  function takeLink() {
    var v = $('#lg-code').value, c = /kode=(\d{8})/.exec(v), s = /server=([^&\s#]+)/.exec(v);
    if (!c) return;
    $('#lg-code').value = c[1];
    if (s) { try { $('#lg-server').value = decodeURIComponent(s[1]); } catch (e) { /* ingen */ } }
  }
  $('#lg-code').addEventListener('input', takeLink);
  $('#lg-other').onclick = function () { $('#lg-srv-box').hidden = false; this.hidden = true; };
  $('#lg-go').onclick = function () {
    takeLink();
    var code = $('#lg-code').value.replace(/\D/g, ''), server = $('#lg-server').value.trim();
    if (!SERVER_RE.test(server)) { $('#lg-srv-box').hidden = false; $('#lg-msg').textContent = 'Serverens adresse skal ligne https://script.google.com/macros/s/…/exec'; return; }
    if (code.length !== 8) { $('#lg-msg').textContent = 'Skriv de 8 cifre fra koden.'; return; }
    store.set(LS.server, server);
    $('#lg-go').disabled = true; $('#lg-msg').textContent = '';
    call('pair', { code: code, deviceName: deviceName() }).then(function (r) {
      store.set(LS.key, r.key); store.set(LS.person, r.person || '');
      history.replaceState(null, '', location.pathname);
      start();
    }, function (err) { $('#lg-msg').textContent = err.message; }).then(function () { $('#lg-go').disabled = false; });
  };
  $('#logout').onclick = function () {
    if (S.queue.length) { toast('Der er bilag, der ikke er sendt endnu. Send eller slet dem først.'); return; }
    if (!confirm('Glem denne telefon? Du skal bruge en ny kode for at forbinde den igen.')) return;
    call('logoutDevice').catch(function () { /* nøglen glemmes alligevel */ }).then(function () { [LS.key, LS.person, LS.state].forEach(store.del); showLogin('Telefonen er glemt.'); });
  };

  // ---------- data fra serveren ----------
  function loadState() {
    return call('bilagState').then(function (st) {
      S.cars = st.cars || []; S.bilag = st.bilag || []; S.ready = st.ready !== false;
      store.set(LS.state, JSON.stringify({ cars: S.cars, bilag: S.bilag, ready: S.ready }));
      renderCars(); renderStatus();
    }, function (err) { if (err.code !== 'AUTH') { renderStatus(); if (!temporary(err)) toast(err.message); } });
  }
  function loadCar(id) {
    S.carInfo = null; S.carErr = ''; renderCounted();
    call('bilagCar', { carId: id }).then(function (r) { if (S.carId === id) { S.carInfo = r; renderCounted(); renderForm(); } }, function (err) {
      if (S.carId === id) { S.carErr = temporary(err) ? 'Bilens poster kunne ikke hentes (intet net). Du kan stadig vælge "ny udgift" eller "kun send".' : err.message; renderCounted(); renderForm(); }
    });
  }

  // ---------- billeder og fil ----------
  function decode(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error(/hei[cf]/i.test(file.type + file.name) ? 'Billedet er i HEIC-format, som denne browser ikke kan læse. Tag billedet med telefonen i stedet.' : 'Billedet kunne ikke læses.')); };
      img.src = url;
    });
  }
  function encode(img, maxSide, quality) {
    var w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, maxSide / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.drawImage(img, 0, 0, cw, ch);
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) {
        if (!b) { reject(new Error('Billedet kunne ikke laves om til JPG.')); return; }
        b.arrayBuffer().then(function (ab) { resolve({ bytes: new Uint8Array(ab), w: cw, h: ch }); }, reject);
      }, 'image/jpeg', quality);
    });
  }
  function addFiles(list) {
    var files = Array.prototype.slice.call(list || []);
    $('#file-msg').textContent = '';
    if (!files.length) return;
    var pdfs = files.filter(function (f) { return f.type === 'application/pdf' || /\.pdf$/i.test(f.name); });
    if (pdfs.length) {
      if (pdfs.length > 1 || files.length > 1 || S.pages.length) { $('#file-msg').textContent = 'Vælg enten én PDF eller et eller flere billeder (ikke begge dele).'; return; }
      var f = pdfs[0];
      f.arrayBuffer().then(function (ab) {
        var b = new Uint8Array(ab);
        if (!(b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46)) throw new Error('Filen er ikke en rigtig PDF.');
        if (b.length > MAX_BYTES) throw new Error('PDF\'en er over 9 MB. e-conomic tager højst 9 MB.');
        if (b.length < MIN_BYTES) throw new Error('PDF\'en er under 20 kB, og så små filer smider e-conomic væk. Tag et billede eller skærmbillede af den i stedet.');
        S.pdf = { bytes: b, name: f.name }; renderPages();
      }).catch(function (err) { $('#file-msg').textContent = err.message; });
      return;
    }
    if (S.pdf) { $('#file-msg').textContent = 'Der er allerede valgt en PDF. Fjern den først.'; return; }
    if (S.pages.length + files.length > MAX_PAGES) { $('#file-msg').textContent = 'Højst ' + MAX_PAGES + ' billeder i ét bilag.'; return; }
    var work = $('#file-msg'); work.className = 'msg warn'; work.textContent = 'Gør billedet klar …';
    files.reduce(function (p, file) {
      return p.then(function () {
        return decode(file).then(function (d) {
          // Kun den nedskalerede JPG gemmes (et iPhone-billede på 24-48 MP i hukommelsen x 12 kan få iOS til at lukke siden)
          return encode(d.img, MAX_SIDE, 0.85).then(function (jpg) {
            URL.revokeObjectURL(d.url); d.img.src = '';
            S.pages.push({ bytes: jpg.bytes, w: jpg.w, h: jpg.h, url: URL.createObjectURL(new Blob([jpg.bytes], { type: 'image/jpeg' })) });
            renderPages();
          });
        });
      });
    }, Promise.resolve()).then(function () { work.textContent = ''; work.className = 'msg'; }, function (err) { work.className = 'msg'; work.textContent = err.message; });
  }
  $('#in-cam').onchange = function () { addFiles(this.files); this.value = ''; };
  $('#in-file').onchange = function () { addFiles(this.files); this.value = ''; };
  function renderPages() {
    var box = $('#pages');
    if (S.pdf) { box.innerHTML = '<div class="pg pdf">' + esc(S.pdf.name) + '<br>' + Math.round(S.pdf.bytes.length / 1000) + ' kB<button type="button" data-rm="pdf" aria-label="Fjern PDF">×</button></div>'; }
    else box.innerHTML = S.pages.map(function (p, i) { return '<div class="pg"><img src="' + esc(p.url) + '" alt="Side ' + (i + 1) + '"><span class="n">' + (i + 1) + '</span><button type="button" data-rm="' + i + '" aria-label="Fjern side ' + (i + 1) + '">×</button></div>'; }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-rm]'), function (b) {
      b.onclick = function () { var k = b.getAttribute('data-rm'); if (k === 'pdf') S.pdf = null; else { var p = S.pages.splice(+k, 1)[0]; if (p) URL.revokeObjectURL(p.url); } renderPages(); };
    });
  }
  /** Den fil, der sendes: { mime, bytes }. Billeder samles til én PDF og gøres skarpere/mindre, hvis e-conomics grænser kræver det. */
  function makeFile() {
    if (S.pdf) return Promise.resolve({ mime: 'application/pdf', bytes: S.pdf.bytes });
    var pdf = BILAG_PDF.build(S.pages);
    if (pdf.length >= MIN_BYTES && pdf.length <= MAX_BYTES) return Promise.resolve({ mime: 'application/pdf', bytes: pdf });
    var big = pdf.length > MAX_BYTES;
    // Lav om ud fra den JPG, vi har (mindre og grovere hvis for stor; højeste kvalitet hvis under e-conomics 20 kB)
    return S.pages.reduce(function (acc, p) {
      return acc.then(function (list) {
        return decode(new Blob([p.bytes], { type: 'image/jpeg' })).then(function (d) {
          return encode(d.img, big ? 1500 : MAX_SIDE, big ? 0.7 : 0.97).then(function (j) { URL.revokeObjectURL(d.url); list.push(j); return list; });
        });
      });
    }, Promise.resolve([])).then(function (again) {
      var pdf2 = BILAG_PDF.build(again);
      if (pdf2.length > MAX_BYTES) throw new Error('Billederne fylder over 9 MB tilsammen. Del dem i to bilag.');
      if (pdf2.length < MIN_BYTES) throw new Error('Bilaget fylder under 20 kB, og så små filer smider e-conomic væk. Tag billedet tættere på, så det fylder mere.');
      return { mime: 'application/pdf', bytes: pdf2 };
    });
  }

  // ---------- bil ----------
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
  function renderCars() {
    var q = norm($('#car-q').value), list = $('#car-list'), html = '';
    var match = function (c) { return !q || norm(c.reg).indexOf(q) >= 0 || norm(c.model).indexOf(q) >= 0; };
    var byReg = function (a, b) { return String(a.reg).localeCompare(String(b.reg)); };
    var stock = S.cars.filter(function (c) { return !c.sold && match(c); }).sort(byReg);
    var sold = q ? S.cars.filter(function (c) { return c.sold && match(c); }).sort(function (a, b) { return String(b.soldDate).localeCompare(String(a.soldDate)); }).slice(0, 30) : [];
    var btn = function (id, reg, sub) { return '<button type="button" role="option" data-car="' + esc(id) + '" aria-selected="' + (S.carId === id) + '"><span class="reg">' + esc(reg) + '</span><span class="sub">' + esc(sub) + '</span></button>'; };
    if (S.tab === 'bilag' && (!q || 'ingen bil'.indexOf(q) >= 0)) html += btn('', 'Ingen bil', 'fælles udgift eller kun send');
    if (stock.length) html += '<div class="lbl">På lager</div>' + stock.map(function (c) { return btn(c.id, c.reg, c.model + ' · ' + c.status); }).join('');
    if (sold.length) html += '<div class="lbl">Solgte</div>' + sold.map(function (c) { return btn(c.id, c.reg, c.model + ' · solgt ' + fmtDate(c.soldDate)); }).join('');
    if (!stock.length && !sold.length && q) html += '<p class="muted small" style="padding:8px 10px;margin:0">Ingen bil passer på søgningen.</p>';
    if (!S.cars.length && !q) html += '<p class="muted small" style="padding:8px 10px;margin:0">Henter biler …</p>';
    list.innerHTML = html;
    Array.prototype.forEach.call(list.querySelectorAll('[data-car]'), function (b) { b.onclick = function () { pickCar(b.getAttribute('data-car')); }; });
  }
  $('#car-q').oninput = renderCars;
  function pickCar(id) {
    S.carId = id; S.carInfo = null; S.carErr = '';
    Array.prototype.forEach.call(document.querySelectorAll('input[name=mode],input[name=mode0]'), function (r) { r.checked = false; });
    renderCars();
    if (id) loadCar(id);
    renderForm();
  }
  function carById(id) { for (var i = 0; i < S.cars.length; i++) if (S.cars[i].id === id) return S.cars[i]; return null; }

  var KIND = { buy: 'Købspris', udgift: 'Udgift', opgave: 'Udført opgave', time: 'Timer', reklamation: 'Reklamation', aaben: 'Åben opgave – tæller først, når den er lavet' };
  function renderCounted() {
    var box = $('#counted');
    if (!S.carId) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var mode = curMode();
    if (S.carErr) { box.innerHTML = '<p class="msg warn">' + esc(S.carErr) + '</p>'; return; }
    if (!S.carInfo) { box.innerHTML = '<p class="muted small">Henter det, der allerede tæller på bilen …</p>'; return; }
    var posts = S.carInfo.posts, sel = linkId(), open = posts.filter(function (p) { return p.kind === 'aaben'; });
    posts = posts.filter(function (p) { return p.kind !== 'aaben'; });
    box.className = 'counted' + (mode === 'post' ? ' pick' : '');
    box.innerHTML = '<h3>Det tæller allerede på bilen' + (mode === 'post' ? ' – vælg den post, bilaget hører til' : '') + '</h3><ul>' + posts.map(function (p) {
      var can = p.kind !== 'time';
      var amt = p.kind === 'time' ? hrs(p.hours) : kr(p.amount) + (p.hours ? ' · ' + hrs(p.hours) : '');
      var sub = p.kind === 'buy' ? (p.date ? 'købt ' + fmtDate(p.date) : '') : (p.auto === 'kanal' ? 'fast gebyr' : p.auto === 'bilag' ? 'fra bilag' : KIND[p.kind]) + (p.date ? ' · ' + fmtDate(p.date) : '');
      return '<li><label><input type="radio" name="link" value="' + esc(p.id) + '"' + (can ? '' : ' disabled') + (sel === p.id ? ' checked' : '') + '><span>' + esc(p.desc) + '<br><span class="muted small">' + esc(sub) + '</span></span><span class="amt">' + esc(amt) + '</span></label></li>';
    }).join('') + '</ul>' + (posts.length ? '' : '<p class="muted small">Intet endnu.</p>') +
      (open.length ? '<h3 style="margin-top:10px">Åbne opgaver (tæller ikke endnu)</h3><ul>' + open.map(function (p) {
        return '<li><label><span>' + esc(p.desc) + '<br><span class="muted small">Er bilaget til denne opgave: kryds den af med prisen i Bilarkiv først, tryk Opdatér her, og vælg den så under "Hører til". (Vælger du "Ny udgift", skal opgaven senere krydses af UDEN pris.)</span></span><span class="amt">ca. ' + esc(kr(p.amount)) + '</span></label></li>';
      }).join('') + '</ul>' : '');
    Array.prototype.forEach.call(box.querySelectorAll('input[name=link]'), function (r) { r.onchange = renderFix; });
    renderFix();
  }
  function curMode() {
    var r = document.querySelector(S.carId ? 'input[name=mode]:checked' : 'input[name=mode0]:checked');
    return S.tab === 'timer' ? 'timer' : (r ? r.value : '');
  }
  function linkId() { var r = document.querySelector('input[name=link]:checked'); return r ? r.value : ''; }
  function linkPost() { var id = linkId(); if (!id || !S.carInfo) return null; for (var i = 0; i < S.carInfo.posts.length; i++) if (S.carInfo.posts[i].id === id) return S.carInfo.posts[i]; return null; }
  function renderFix() {
    var p = curMode() === 'post' ? linkPost() : null, a = parseNum($('#in-amount').value), box = $('#fix-box');
    var show = !!p && typeof a === 'number' && !isNaN(a) && a > 0 && a !== (p.amount == null ? null : Number(p.amount));
    box.hidden = !show;
    if (!show) { $('#in-fix').checked = false; return; }
    $('#fix-text').textContent = 'Ret beløbet på "' + p.desc + '" fra ' + kr(p.amount) + ' til ' + kr(a);
  }
  $('#in-amount').oninput = renderFix;
  Array.prototype.forEach.call(document.querySelectorAll('input[name=mode],input[name=mode0]'), function (r) { r.onchange = function () { renderCounted(); renderForm(); }; });

  // ---------- formular ----------
  function setTab(t) {
    S.tab = t;
    $('#tab-bilag').setAttribute('aria-selected', t === 'bilag'); $('#tab-timer').setAttribute('aria-selected', t === 'timer');
    if (t === 'timer' && S.carId === '') S.carId = null;
    renderCars(); renderCounted(); renderForm();
  }
  $('#tab-bilag').onclick = function () { setTab('bilag'); };
  $('#tab-timer').onclick = function () { setTab('timer'); };
  function renderForm(noCounted) {
    var t = S.tab === 'timer', car = !!S.carId, none = S.carId === '', mode = curMode();
    $('#files-box').hidden = t;
    $('#mode-car').hidden = t || !car;
    $('#mode-post').disabled = !S.carInfo;
    $('#mode-nocar').hidden = t || !none;
    $('#f-amount').hidden = t || mode === 'send';
    $('#f-hours').hidden = !car;
    $('#go').textContent = t ? 'Gem timer' : 'Send bilag';
    if (!noCounted && car && S.carInfo) { var b = $('#counted'); b.className = 'counted' + (mode === 'post' ? ' pick' : ''); }
    renderFix();
  }
  function formMsg(m) { $('#form-msg').textContent = m || ''; }

  $('#go').onclick = function () {
    if (S.busy) return;
    formMsg('');
    var t = S.tab === 'timer', mode = curMode();
    var desc = $('#in-desc').value.trim(), date = $('#in-date').value || today();
    var amount = parseNum($('#in-amount').value), hours = parseNum($('#in-hours').value);
    if (S.carId === null) return formMsg('Vælg en bil' + (t ? '.' : ' eller "Ingen bil".'));
    if (hours !== null && (isNaN(hours) || hours < 0 || hours > 200)) return formMsg('Timerne skal være et tal, fx 1,5.');
    if (t) {
      if (!(hours > 0)) return formMsg('Skriv antal timer.');
      return queueAndSend({ id: newId(), kind: 'time', state: 'waiting', createdAt: Date.now(), label: labelFor(desc || 'Timer', null, hours),
        payload: { id: null, carId: S.carId, type: 'time', data: { date: date, desc: desc, cat: '', hours: hours } } });
    }
    if (!S.pdf && !S.pages.length) return formMsg('Tag et billede eller vælg en fil.');
    if (!mode) return formMsg(S.carId ? 'Vælg, om bilaget er en ny udgift, hører til en post, eller kun skal sendes.' : 'Vælg, om bilaget skal tælle med i regnskabet.');
    if (!desc) return formMsg('Skriv en kort tekst, fx "bremseklodser".');
    if (amount !== null && isNaN(amount)) return formMsg('Beløbet skal være et tal, fx 1.250,00.');
    if ((mode === 'ny' || mode === 'regnskab') && !(amount > 0)) return formMsg('Skriv beløbet uden moms.');
    var link = mode === 'post' ? linkPost() : null;
    if (mode === 'post' && !link) return formMsg('Vælg den post, bilaget hører til.');
    var fix = !!link && $('#in-fix').checked && !$('#fix-box').hidden;
    if (mode === 'ny' && S.carInfo) {
      var same = S.carInfo.posts.filter(function (p) { return p.amount != null && Number(p.amount) === amount; })[0];
      if (same && !confirm('Der står allerede "' + same.desc + '" på ' + kr(same.amount) + ' på bilen. Er det samme bilag, så tryk Annullér og vælg "Hører til en post". Tryk OK for at lave en NY udgift alligevel.')) return;
      // Købsfakturaen må aldrig blive en ekstra udgift: købsprisen tæller allerede
      var buy = S.carInfo.posts.filter(function (p) { return p.kind === 'buy'; })[0];
      var buyish = /køb/i.test(desc) || (buy && buy.amount > 0 && Math.abs(amount - buy.amount) <= buy.amount * 0.1);
      if (!same && buyish && !confirm('Er det købsfakturaen? Købsprisen (' + kr(buy && buy.amount) + ') tæller allerede, så vælg i stedet "Hører til en post" → Købspris. Tryk OK, hvis det ER en ny, ekstra udgift.')) return;
    }
    S.busy = true; $('#go').disabled = true; formMsg('');
    makeFile().then(function (f) {
      var car = carById(S.carId);
      var payload = { id: null, carId: S.carId, desc: desc, date: date, amount: mode === 'send' ? null : amount, hours: S.carId ? hours : null, mode: mode,
        linkId: link ? link.id : '', fix: fix, linkFrom: fix ? (link.amount == null ? null : Number(link.amount)) : null, mime: f.mime, data: b64(f.bytes) };
      if (mode === 'post' && !fix) payload.amount = amount === null || isNaN(amount) ? null : amount;
      return queueAndSend({ id: newId(), kind: 'bilag', state: 'waiting', createdAt: Date.now(), label: labelFor(desc, payload.amount, payload.hours, car), payload: payload });
    }).catch(function (err) { formMsg(err.message); }).then(function () { S.busy = false; $('#go').disabled = false; });
  };
  function labelFor(desc, amount, hours, car) { car = car || carById(S.carId); return { desc: desc, amount: amount, hours: hours, reg: car ? car.reg : '', date: $('#in-date').value || today() }; }

  function queueAndSend(entry) {
    entry.payload.id = entry.id;
    return qPut(entry).then(function (saved) {
      if (!saved) { formMsg('Telefonen kunne ikke gemme bilaget, så det er IKKE sendt. Prøv igen.'); return; }
      S.queue.push(entry);
      resetForm();
      toast(entry.kind === 'time' ? 'Gemmer timerne …' : 'Sender bilaget …');
      showStatus(); pump();
    });
  }
  function resetForm() {
    S.pages.forEach(function (p) { URL.revokeObjectURL(p.url); });
    S.pages = []; S.pdf = null; renderPages();
    ['#in-desc', '#in-amount', '#in-hours', '#car-q'].forEach(function (s) { $(s).value = ''; });
    $('#in-date').value = today(); $('#in-fix').checked = false;
    S.carId = null; S.carInfo = null; S.carErr = '';
    Array.prototype.forEach.call(document.querySelectorAll('input[name=mode],input[name=mode0]'), function (r) { r.checked = false; });
    renderCars(); renderCounted(); renderForm();
  }

  // ---------- køen: send én ad gangen ----------
  var pumping = false, retryT = 0;
  function pump() {
    if (pumping || !store.get(LS.key)) return;   // uden adgang sendes intet (ellers kører samme bilag i ring); start() sætter køen i gang igen efter ny kode
    var now = Date.now(), next = S.queue.filter(function (e) { return e.state === 'waiting' && !(e.retryAt > now); })[0];
    if (!next) {
      // Intet er klar nu: sæt uret til det første, der bliver klar (et fælles ur må ikke glemme et bilag, der venter længere)
      var at = S.queue.filter(function (e) { return e.state === 'waiting' && e.retryAt > now; }).map(function (e) { return e.retryAt; }).sort()[0];
      if (at) retryLater(at - now);
      return;
    }
    pumping = true; next.inFlight = true; showStatus();
    // Promise.resolve().then: også en fejl, der kastes med det samme (fx for lidt hukommelse), bliver fanget nedenfor
    var p = Promise.resolve().then(function () { return next.kind === 'time' ? call('addItem', next.payload) : call('sendBilag', next.payload, 180000); });
    p.then(function (r) {
      next.inFlight = false;
      if (next.kind === 'time') { toast('Timerne er gemt i Bilarkiv.'); return soon(drop(next)); }
      var b = r.bilag;
      if (!b || !b.id) throw new Error('svar uden bilag');
      mergeServer(b);
      next.retryAt = 0; next.tries = 0;
      if (b.mail === 'sent') { S.ready = true; toast(b.fixed === 'conflict' ? 'Sendt. Men beløbet på posten blev ikke rettet: en anden havde ændret det.' : 'Bilaget er sendt til e-conomic.'); return soon(drop(next)); }
      next.state = b.mail === 'unknown' ? 'unknown' : 'failed'; next.error = b.error || '';
      delete next.payload.confirmResend; delete next.payload.markSent;
      if (b.saved) delete next.payload.data;   // serveren har filen; spar plads i telefonen
      return soon(qPut(next));
    }, function (err) {
      next.inFlight = false;
      if (temporary(err)) {
        delete next.payload.confirmResend;   // et ja til "send igen" gælder ét forsøg: kom svaret ikke frem, kan mailen være gået, så du skal spørges igen
        // Vent længere og længere (30 sek., 1, 2, 4 … højst 10 min.), så et stort bilag på dårligt net ikke sendes igen hvert halve minut
        next.tries = (next.tries || 0) + 1;
        var wait = Math.min(30000 * Math.pow(2, next.tries - 1), 600000);
        next.error = err.message + ' Prøver igen om ' + (wait < 60000 ? Math.round(wait / 1000) + ' sek.' : Math.round(wait / 60000) + ' min.') + ' (forsøg ' + next.tries + ').';
        next.retryAt = Date.now() + wait; retryLater(wait); return soon(qPut(next));
      }
      if (err.code === 'AUTH') return;
      if (typeof err.code !== 'string') throw err;   // ikke serverens svar, men en uventet fejl i telefonen
      next.state = 'rejected'; next.error = err.message;
      return soon(qPut(next));
    }).then(null, function () {
      // Uventet fejl (fx et svar uden indhold): bilaget bliver liggende og prøves igen senere med samme id. Køen må aldrig gå i stå.
      next.inFlight = false; next.tries = (next.tries || 0) + 1;
      delete next.payload.confirmResend;
      var later = Math.min(30000 * Math.pow(2, next.tries - 1), 600000);
      next.error = 'Uventet svar. Prøver igen senere (forsøg ' + next.tries + ').';
      next.retryAt = Date.now() + later; retryLater(later); return soon(qPut(next));
    }).then(done, done);
    function done() { pumping = false; showStatus(); pump(); }
  }
  /** En fejl i visningen må aldrig standse køen. */
  function showStatus() { try { renderStatus(); } catch (e) { /* vises næste gang */ } }
  /** Telefonens lager kan i sjældne tilfælde undlade at svare: vent højst 20 sek., så køen ikke går i stå. Køen i hukommelsen er rettet i forvejen. */
  function soon(p) { return Promise.race([p, new Promise(function (resolve) { setTimeout(resolve, 20000); })]); }
  function retryLater(ms) { clearTimeout(retryT); retryT = setTimeout(pump, (ms || 30000) + 500); }
  /** Prøv alt, der venter på net, nu (net tilbage, appen åbnet igen, Opdatér). */
  function retryNow() { S.queue.forEach(function (e) { e.retryAt = 0; }); pump(); }
  function drop(e) { S.queue = S.queue.filter(function (x) { return x.id !== e.id; }); return qDel(e.id); }
  function mergeServer(b) { S.bilag = [b].concat(S.bilag.filter(function (x) { return x.id !== b.id; })); }
  window.addEventListener('online', function () { setOnline(true); if (store.get(LS.key)) { retryNow(); loadState(); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && store.get(LS.key)) { retryNow(); loadState(); } });

  /** Send igen (fejlede) eller efter du har tjekket e-conomic (uvist). Virker også for et bilag, telefonen ikke selv har i køen. */
  function resend(id, how) {
    var e = S.queue.filter(function (x) { return x.id === id; })[0];
    if (!e) {
      var b = S.bilag.filter(function (x) { return x.id === id; })[0];
      if (!b) return;
      e = { id: id, kind: 'bilag', createdAt: b.createdAt, label: { desc: b.desc, amount: b.amount, hours: b.hours, reg: b.reg, date: b.date },
        payload: { id: id, carId: b.carId, desc: b.desc, date: b.date, amount: b.amount, hours: b.hours, mode: b.mode, linkId: b.linkId, fix: b.fix, linkFrom: b.linkFrom } };
      S.queue.push(e);
    }
    if (how === 'confirm') e.payload.confirmResend = true;
    if (how === 'mark') e.payload.markSent = true; else delete e.payload.markSent;
    e.state = 'waiting'; e.error = ''; e.retryAt = 0;
    qPut(e).then(function () { showStatus(); pump(); });
  }
  function removeLocal(id) {
    var e = S.queue.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    if (!confirm('Slet bilaget fra telefonen? Det er ikke sendt til e-conomic. Er udgiften eller timerne allerede gemt i Bilarkiv, bliver de stående – lav så IKKE bilaget igen.')) return;
    drop(e).then(renderStatus);
  }

  // ---------- status ----------
  function renderStatus() {
    var ul = $('#status'), rows = [], seen = {};
    S.queue.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).forEach(function (e) { seen[e.id] = 1; rows.push({ local: e, srv: S.bilag.filter(function (x) { return x.id === e.id; })[0] }); });
    S.bilag.forEach(function (b) { if (!seen[b.id]) rows.push({ srv: b }); });
    if (!rows.length) { ul.innerHTML = '<li class="muted small">Ingen bilag endnu.</li>'; return; }
    ul.innerHTML = (S.ready ? '' : '<li class="err">Bilagsmailen er ikke sat op hos Google endnu, så bilag kan ikke sendes.</li>') + rows.slice(0, 30).map(function (r) {
      var e = r.local, b = r.srv || {}, L = e ? e.label : { desc: b.desc, amount: b.amount, hours: b.hours, reg: b.reg, date: b.date };
      var st = e ? (e.inFlight ? 'sending' : e.state) : b.mail;
      var badge = { sent: ['ok', 'sendt'], sending: ['wait', 'sender …'], waiting: ['wait', 'venter på net'], failed: ['bad', 'fejlede'], unknown: ['bad', 'uvist'], rejected: ['bad', 'afvist'], '': ['wait', 'ikke sendt'] }[st] || ['wait', st];
      if (e && e.kind === 'time') badge = e.inFlight ? ['wait', 'gemmer …'] : (e.state === 'rejected' ? ['bad', 'afvist'] : ['wait', 'venter på net']);
      var title = (L.reg ? L.reg + ' · ' : '') + L.desc;
      var sub = [fmtDate(L.date), L.amount != null ? kr(L.amount) + ' uden moms' : '', L.hours ? hrs(L.hours) : '', e && e.kind === 'time' ? 'kun timer' : ''].filter(Boolean).join(' · ');
      var err = e && e.error ? e.error : (st === 'failed' || st === 'unknown' ? b.error : '');
      var act = '';
      if (st === 'failed' || st === 'rejected' || st === '') act = '<button class="btn small" data-again="' + esc(r.local ? e.id : b.id) + '">Send igen</button>';
      if (st === 'unknown') act = '<button class="btn small" data-mark="' + esc(e ? e.id : b.id) + '">Den er i e-conomic</button><button class="btn small" data-confirm="' + esc(e ? e.id : b.id) + '">Den er IKKE i e-conomic – send igen</button>';
      if (e && (st === 'rejected' || !r.srv) && (st === 'rejected' || st === 'failed' || st === 'unknown' || (st === 'waiting' && !e.inFlight))) act += '<button class="btn small" data-del="' + esc(e.id) + '">Slet</button>';
      return '<li><span class="t">' + esc(title) + '</span><span class="badge ' + badge[0] + '">' + esc(badge[1]) + '</span><span class="s">' + esc(sub) + '</span>' +
        (err ? '<span class="err">' + esc(err) + '</span>' : '') + (act ? '<span class="act">' + act + '</span>' : '') + '</li>';
    }).join('');
    Array.prototype.forEach.call(ul.querySelectorAll('[data-again]'), function (x) { x.onclick = function () { resend(x.getAttribute('data-again'), 'again'); }; });
    Array.prototype.forEach.call(ul.querySelectorAll('[data-mark]'), function (x) { x.onclick = function () { if (confirm('Har du set bilaget i e-conomics Inbox? Så markeres det som sendt (intet sendes igen).')) resend(x.getAttribute('data-mark'), 'mark'); }; });
    Array.prototype.forEach.call(ul.querySelectorAll('[data-confirm]'), function (x) { x.onclick = function () { if (confirm('Har du tjekket e-conomics Inbox, og bilaget er der IKKE? Så sendes det igen.')) resend(x.getAttribute('data-confirm'), 'confirm'); }; });
    Array.prototype.forEach.call(ul.querySelectorAll('[data-del]'), function (x) { x.onclick = function () { removeLocal(x.getAttribute('data-del')); }; });
  }
  $('#refresh').onclick = function () { retryNow(); loadState(); };

  // ---------- start ----------
  function start() {
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = (store.get(LS.person) || '') + ' · ' + deviceName();
    try { var c = JSON.parse(store.get(LS.state) || 'null'); if (c) { S.cars = c.cars || []; S.bilag = c.bilag || []; S.ready = c.ready !== false; } } catch (e) { /* intet gemt */ }
    $('#in-date').value = today();
    renderCars(); renderCounted(); renderForm(); renderPages();
    qAll().then(function (q) {
      S.queue = q.map(function (e) { e.inFlight = false; e.retryAt = 0; return e; });   // appen er lige åbnet: prøv alt, der venter, med det samme
      showStatus(); pump(); loadState();
    });
  }
  if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('sw.js').catch(function () { /* virker uden */ }); } catch (e) { /* virker uden */ } }
  window.BILAG_APP = { S: S, parseNum: parseNum, pump: pump, retryNow: retryNow, qAll: qAll };   // til testene
  if (store.get(LS.key) && store.get(LS.server) && !/kode=/.test(location.hash)) start(); else showLogin();
})();
