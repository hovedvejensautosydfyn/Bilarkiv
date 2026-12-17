/* Fase 3 på bilsiden: dokumenter (slutseddel m.m.), tjeklister, annoncetekst og salgsforløb.
 * Hænges på bilsiden af views-car.js via BA.docsCarSection (kortet) og BA.docsCarAct (knapperne). */
(function () {
  'use strict';
  var BA = window.BA, U = BA.u, $ = U.$, esc = U.esc;
  var KORE_APP = 'https://hovedvejensautosydfyn.github.io/Koreseddel/';

  function D() { return BA.docs; }
  function itemsOf(car, type) { return BA.store.itemsOf(car.id, type); }

  // ---------------------------------------------------------------------------
  // Tidligere dokumenter på bilen (de, serveren har lavet: fil-poster med "doc")
  // ---------------------------------------------------------------------------
  function parseDoc(f) { try { var d = JSON.parse(f.doc || ''); return d && d.k && d.v ? d : null; } catch (e) { return null; } }
  /** Seneste dokument af en slags: { fil, k, v } eller null. */
  function lastMade(car, kind) {
    var best = null;
    itemsOf(car, 'fil').forEach(function (f) {
      var d = f.doc ? parseDoc(f) : null;
      if (d && d.k === kind && (!best || (f.createdAt || 0) >= (best.fil.createdAt || 0))) best = { fil: f, k: d.k, v: d.v };
    });
    return best;
  }

  // ---------------------------------------------------------------------------
  // Kortet på bilsiden
  // ---------------------------------------------------------------------------
  BA.docsCarSection = function (car) {
    var sold = BA.isSold(car.status);
    var broker = BA.todo.isBroker(car.channel);
    var kinds = broker ? [['faftale', 'Formidlingsaftale'], ['fslut', 'Slutseddel (formidling)'], ['fafregn', 'Afregning til ejer'], ['fuld', 'Fuldmagt'], ['kore', 'Køreseddel']]
      : [['slut', 'Slutseddel'], ['engros', 'Engros-slutseddel'], ['fuld', 'Fuldmagt'], ['kore', 'Køreseddel']];
    var h = '<div class="hd"><h2>Dokumenter og lister</h2></div>';
    h += '<div class="btnrow">' + kinds.map(function (k) { return '<button type="button" class="btn small' + (sold && (k[0] === 'slut' || k[0] === 'fslut') ? ' primary' : '') + '" data-act="doc-new" data-kind="' + k[0] + '">' + esc(k[1]) + '</button>'; }).join('') +
      '<button type="button" class="btn small" data-act="ns-fuld">📨 Send fuldmagt (Nextsign)</button></div>';
    var pend = BA.store.pendingDocs ? BA.store.pendingDocs(car.id) : [];
    pend.forEach(function (p) {
      var label = (D().SPECS[p.kind] || {}).label || 'Dokument';
      h += '<div class="li"><div class="main"><div class="t">' + esc(label) + ' – ' + (p.state === 'failed' ? 'kunne ikke laves (se Mere → Kunne ikke gemmes)' : 'laves som PDF …') + '</div><div class="m muted small">Den ligger under Papirer, når den er færdig.</div></div></div>';
    });
    var g = D().progress('gennemgang', BA.S.items, car.id), k = D().progress('klargoering', BA.S.items, car.id);
    h += '<button type="button" class="listbtn" data-act="chk-open" data-list="gennemgang"><span>Gennemgang ved ankomst</span><b>' + g.done + ' af ' + g.total + (g.fejl ? ' · ' + g.fejl + ' fejl' : '') + ' ›</b></button>';
    h += '<button type="button" class="listbtn" data-act="chk-open" data-list="klargoering"><span>Klargøring</span><b>' + k.done + ' af ' + k.total + ' ›</b></button>';
    h += '<div class="btnrow" style="margin-top:10px"><button type="button" class="btn small" data-act="ad-open">✍️ Lav annoncetekst</button>' +
      '<button type="button" class="btn small" data-act="sign-open">🏷️ Prisskilt</button>' +
      '<a class="btn small" href="' + KORE_APP + '" target="_blank" rel="noopener" data-act="kore-app">Åbn Køreseddel-appen</a></div>' +
      '<div class="muted small" style="margin-top:6px">Køreseddel-appen kan ikke udfylde sig selv endnu. Knappen kopierer bilens oplysninger, så du kan indsætte dem der. “Køreseddel” ovenfor er papirblanketten.</div>';
    if (BA.signCarSection) h += BA.signCarSection(car);
    if (sold && (car.status === 'Solgt' || car.status === 'Udleveret' || car.status === 'Reklamation')) h += saleHtml(car);
    return h;
  };

  function saleHtml(car) {
    var T = BA.todo;
    var h = '<div class="hd" style="margin-top:14px"><h2>Salgsforløb</h2></div>';
    T.saleSteps(car, itemsOf(car)).forEach(function (s) {
      var at = T.lastTick(BA.S.items, car.id, s[0]);
      h += '<div class="li' + (at ? ' done' : '') + '"><div class="main"><div class="t">' + (at ? '✓ ' : '') + esc(s[1]) + '</div>' + (at ? '<div class="m muted small">' + esc(U.fmtLocal(at)) + '</div>' : '') + '</div>' +
        (at ? '' : '<button type="button" class="btn small" data-act="sale-step" data-tick="' + esc(s[0]) + '">' + esc(s[2]) + '</button>') + '</div>';
    });
    return h;
  }

  BA.docsCarAct = function (act, car, el) {
    switch (act) {
      case 'doc-new': openDoc(car, el.getAttribute('data-kind')); return true;
      case 'ns-fuld': openNextsign(car); return true;
      case 'chk-open': openChecklist(car, el.getAttribute('data-list')); return true;
      case 'ad-open': openAd(car); return true;
      case 'sign-open': if (BA.signOpen) BA.signOpen(car); return true;
      case 'kore-app': {
        var txt = [car.model, car.reg, car.vin].filter(Boolean).join(' · ');
        U.copy(txt).then(function (ok) { BA.toast(ok ? 'Bilens oplysninger er kopieret: ' + txt : 'Kunne ikke kopiere.', { long: true }); });
        return true;   // linket åbnes af browseren
      }
      case 'sale-step': {
        var kind = el.getAttribute('data-tick');
        if (BA.todo.lastTick(BA.S.items, car.id, kind)) return true;
        BA.store.addItem(car.id, 'tick', { kind: kind, at: Date.now() });
        BA.toast(BA.store.tickName(kind) + ' ✓');
        return true;
      }
    }
    return false;
  };

  // ---------------------------------------------------------------------------
  // Fuldmagt via Nextsign: køberen får et link, udfylder CPR, adresse og forsikring og skriver under med MitID.
  // Bilens oplysninger sendes med (låst i formularen). Kræver internet: serveren kalder Nextsign med det samme.
  // ---------------------------------------------------------------------------
  // Et tryk, hvor vi ikke ved, om Nextsign nåede at sende (ingen forbindelse, timeout, 409), huskes 15 min pr. bil.
  // Trykkes der igen med samme navn og modtager, bruges samme id, så Nextsign aldrig sender to gange – også selv om vinduet har været lukket.
  var NS_PENDING = 'ba-ns-pending', NS_PENDING_MS = 15 * 60 * 1000;
  function nsPending(carId, val) {
    var all = {};
    try { all = JSON.parse(sessionStorage.getItem(NS_PENDING) || '{}') || {}; } catch (e) { all = {}; }
    if (val === undefined) { var p = all[carId]; return p && Date.now() - p.at < NS_PENDING_MS ? p : null; }
    if (val) all[carId] = val; else delete all[carId];
    try { sessionStorage.setItem(NS_PENDING, JSON.stringify(all)); } catch (e) { /* privat tilstand: kun i hukommelsen */ }
    return null;
  }
  function nsPhone(raw) {
    var p = String(raw || '').replace(/[\s\-().]/g, '');
    if (/^00\d/.test(p)) p = '+' + p.slice(2);
    if (/^\d{8}$/.test(p)) p = '+45' + p;
    else if (/^45\d{8}$/.test(p)) p = '+' + p;
    return /^\+\d{8,15}$/.test(p) ? p : '';
  }

  function openNextsign(car) {
    var busy = false;
    var phone = String(car.buyerPhone || '');
    var html = '<p class="small" style="margin:0 0 10px">Kender du ikke købers fulde navn og mail endnu (fx er det ægtefællen, der køber)? <button type="button" class="btn small" id="ns-self">Lad køberen udfylde selv</button></p>' +
      '<p class="muted small" style="margin:0 0 10px">Køberen får et link og udfylder selv CPR, adresse og forsikring og skriver under med MitID. ' +
      'Bilens oplysninger (' + esc([car.model, car.reg].filter(Boolean).join(', ') || 'bilen') + ') står udfyldt og kan ikke ændres. Det koster 1 kredit i Nextsign, når køberen skriver under. Den underskrevne fuldmagt kommer selv ind på bilen under Papirer.</p>' +
      '<div class="field"><label for="ns-name">Navn på den, der skal have linket (køberen)</label><input id="ns-name" maxlength="200" autocomplete="off"></div>' +
      '<p class="muted small" style="margin:-4px 0 10px">Køberen skriver selv sit fulde navn og CPR-nummer i fuldmagten – det er dét, der står på papiret.</p>' +
      '<div class="field"><label for="ns-ch">Send linket med</label><select id="ns-ch"><option value="email">Mail</option><option value="sms"' + (phone ? ' selected' : '') + '>Sms</option></select></div>' +
      '<div class="field" id="ns-mail-f"' + (phone ? ' hidden' : '') + '><label for="ns-mail">Købers mail</label><input id="ns-mail" inputmode="email" autocapitalize="off" maxlength="200" autocomplete="off"></div>' +
      '<div class="field" id="ns-tel-f"' + (phone ? '' : ' hidden') + '><label for="ns-tel">Købers mobilnummer</label><input id="ns-tel" inputmode="tel" maxlength="20" autocomplete="off" value="' + esc(phone) + '"></div>' +
      '<div class="errtxt" id="ns-err"></div>' +
      '<div class="actions"><button type="button" class="btn" data-close>Luk</button><button type="button" class="btn primary" id="ns-go">Send til køber</button></div>';
    BA.modal('Fuldmagt til underskrift', html, function (box, close) {
      var ch = $('#ns-ch', box), err = $('#ns-err', box), go = $('#ns-go', box), shut = $('[data-close]', box);
      var fields = [$('#ns-name', box), ch, $('#ns-mail', box), $('#ns-tel', box), $('#ns-self', box)];
      function showCh() { var sms = ch.value === 'sms'; $('#ns-mail-f', box).hidden = sms; $('#ns-tel-f', box).hidden = !sms; }
      function lock(on) { busy = on; go.disabled = on; shut.disabled = on; fields.forEach(function (f) { f.disabled = on; }); }
      ch.onchange = showCh;
      shut.onclick = function () { if (!busy) close(); };
      $('#ns-self', box).onclick = function () { if (busy) return; close(); openNsFuldInfo(car); };
      go.onclick = function () {
        if (busy) return;
        var name = $('#ns-name', box).value.trim(), sms = ch.value === 'sms';
        var mail = $('#ns-mail', box).value.trim().toLowerCase(), tel = nsPhone($('#ns-tel', box).value);
        if (!name) { err.textContent = 'Skriv købers navn.'; return; }
        if (sms ? !tel : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) { err.textContent = sms ? 'Skriv et gyldigt mobilnummer (8 cifre, evt. med +45).' : 'Skriv en gyldig mail.'; return; }
        if (!BA.S.online) { err.textContent = 'Kræver internet. Prøv igen, når du er online.'; return; }
        // Samme modtager som et uafklaret tryk lige før → samme id (Nextsign sender så ikke igen). Ellers et nyt tryk.
        var sig = [name, sms ? 'sms' : 'email', sms ? tel : mail, String(car.reg || ''), String(car.model || '')].join('|');
        var pend = nsPending(car.id);
        var opId = pend && pend.sig === sig ? pend.opId : U.uid();
        lock(true); err.textContent = ''; go.textContent = 'Sender …';
        BA.api.call('sendFuldmagt', { carId: car.id, opId: opId, name: name, channel: sms ? 'sms' : 'email', email: sms ? '' : mail, phone: sms ? tel : '' }, { timeout: 45000 }).then(function (res) {
          nsPending(car.id, null);
          lock(false);
          close();
          BA.toast('Fuldmagten er sendt til ' + name + ' ✓ Du kan følge den i Nextsign.', { long: true });
        }, function (e) {
          var code = e && e.code;
          // USER/INPUT: Nextsign eller serveren afviste, intet er oprettet → næste tryk er et nyt. Alt andet er uvist → husk id'et.
          if ((code === 'USER' || code === 'INPUT') && !(pend && pend.sig === sig)) nsPending(car.id, null);   // et tidligere uvist tryk med samme id: behold id'et (ny nøgle kunne sende to gange)
          else nsPending(car.id, { opId: opId, sig: sig, at: Date.now() });
          lock(false); go.textContent = 'Prøv igen';
          err.textContent = (e && e.message) || 'Det gik ikke. Prøv igen.';
        });
      };
    }, { sticky: true });
  }

  // Fuldmagt – køberen udfylder selv: linket sendes til den, Oliver har talt med. De skriver KØBERENS navn og mail (køberen kan være en anden, fx ægtefællen).
  // Når formularen er udfyldt, sender serveren selv fuldmagten til køberens mail (samme formular og samme sikring som slutsedlen).
  function openNsFuldInfo(car) {
    var busy = false;
    var phone = String(car.buyerPhone || '');
    var html = '<ol class="small" style="margin:0 0 10px;padding-left:18px"><li>Linket sendes til den, du har talt med.</li>' +
      '<li>De skriver <b>køberens</b> fulde navn og mail (og adresse og telefon). Køberen kan godt være en anden, fx ægtefællen. Formularen forklarer, at det er til fuldmagten.</li>' +
      '<li>Når det er udfyldt, sender Bilarkiv selv fuldmagten til <b>køberens mail</b>. Køberen skriver CPR, adresse og forsikring og skriver under med sit eget MitID. Det sker normalt efter få sekunder.</li>' +
      '<li>Den underskrevne fuldmagt kommer selv ind på bilen under Papirer. Går noget galt, får du en to-do.</li></ol>' +
      '<p class="muted small" style="margin:0 0 10px">Koster 0,5 kredit, når formularen er udfyldt, og derefter 1 kredit, når køberen skriver under.</p>' +
      '<div class="field"><label for="nfi-name">Navn på den, der skal have linket</label><input id="nfi-name" maxlength="200" autocomplete="off" value="' + esc(car.buyer || '') + '"></div>' +
      '<div class="field"><label for="nfi-ch">Send linket med</label><select id="nfi-ch"><option value="email">Mail</option><option value="sms">Sms</option></select></div>' +
      '<div class="field" id="nfi-mail-f"><label for="nfi-mail">Mail</label><input id="nfi-mail" inputmode="email" autocapitalize="off" maxlength="200" autocomplete="off"></div>' +
      '<div class="field" id="nfi-tel-f" hidden><label for="nfi-tel">Mobilnummer</label><input id="nfi-tel" inputmode="tel" maxlength="20" autocomplete="off" value="' + esc(phone) + '"></div>' +
      '<div class="errtxt" id="nfi-err"></div>' +
      '<div class="actions"><button type="button" class="btn" data-close>Fortryd</button><button type="button" class="btn primary" id="nfi-go">Send linket</button></div>';
    BA.modal('Fuldmagt – køberen udfylder selv', html, function (box, close) {
      var ch = $('#nfi-ch', box), err = $('#nfi-err', box), go = $('#nfi-go', box), shut = $('[data-close]', box);
      var fields = [$('#nfi-name', box), ch, $('#nfi-mail', box), $('#nfi-tel', box)];
      function showCh() { var sms = ch.value === 'sms'; $('#nfi-mail-f', box).hidden = sms; $('#nfi-tel-f', box).hidden = !sms; }
      function lock(on) { busy = on; go.disabled = on; shut.disabled = on; fields.forEach(function (f) { f.disabled = on; }); }
      ch.onchange = showCh;
      shut.onclick = function () { if (!busy) close(); };
      go.onclick = function () {
        if (busy) return;
        var name = $('#nfi-name', box).value.trim(), sms = ch.value === 'sms';
        var mail = $('#nfi-mail', box).value.trim().toLowerCase(), tel = nsPhone($('#nfi-tel', box).value);
        if (!name) { err.textContent = 'Skriv navnet på den, der skal have linket.'; return; }
        if (sms ? !tel : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) { err.textContent = sms ? 'Skriv et gyldigt mobilnummer (8 cifre, evt. med +45).' : 'Skriv en gyldig mail.'; return; }
        if (!BA.S.online) { err.textContent = 'Kræver internet. Prøv igen, når du er online.'; return; }
        var sig = ['finfo', name, sms ? 'sms' : 'email', sms ? tel : mail, String(car.reg || ''), String(car.model || '')].join('|');
        var pkey = 'fuldinfo:' + car.id, pend = nsPending(pkey);
        var opId = pend && pend.sig === sig ? pend.opId : U.uid();
        lock(true); err.textContent = ''; go.textContent = 'Sender …';
        BA.api.call('sendFuldInfo', { carId: car.id, opId: opId, name: name, channel: sms ? 'sms' : 'email', email: sms ? '' : mail, phone: sms ? tel : '' }, { timeout: 45000 }).then(function () {
          nsPending(pkey, null);
          lock(false); close();
          BA.toast('Linket er sendt til ' + name + ' ✓ Fuldmagten sendes af sig selv til køberen, når oplysningerne er udfyldt.', { long: true });
        }, function (e) {
          var code = e && e.code;
          if ((code === 'USER' || code === 'INPUT') && !(pend && pend.sig === sig)) nsPending(pkey, null);   // et tidligere uvist tryk med samme id: behold id'et (ny nøgle kunne sende to gange)
          else nsPending(pkey, { opId: opId, sig: sig, at: Date.now() });
          lock(false); go.textContent = 'Prøv igen';
          err.textContent = (e && e.message) || 'Det gik ikke. Prøv igen.';
        });
      };
    }, { sticky: true });
  }

  // Slutseddel til digital underskrift (til købere, der er kørt hjem): køber skriver under med MitID, derefter Oliver (tegnet).
  // Samme sikring som fuldmagten: låst vindue, og et uafklaret tryk huskes, så et genforsøg aldrig sender to gange.
  function openNsSlut(car, vals, onDone, onSelfFill) {
    var busy = false;
    var buyer = String(vals.buyerName || '').trim(), mail = String(vals.buyerEmail || '').trim().toLowerCase();
    var sig = ['slut', buyer, mail, String(vals.price || ''), String(vals.faults || '').length].join('|');
    var html = '<p style="margin:0 0 10px">Slutsedlen sendes til <b>' + esc(buyer) + '</b> (' + esc(mail) + ').</p>' +
      '<ol class="small" style="margin:0 0 10px;padding-left:18px"><li>Køberen får et link og skriver under med MitID.</li><li>Bagefter får du en mail og skriver under med fingeren (tegnet).</li><li>Begge får den underskrevne slutseddel som PDF på mail, og den kommer selv ind på bilen under Papirer.</li></ol>' +
      '<p class="muted small" style="margin:0 0 10px">Koster 1 kredit, når køberen skriver under, og 0,5, når du gør (intet, hvis køberen ikke skriver under). Linket gælder i 14 dage, og køberen bliver mindet om det. Har bilen kendte fejl, står der på sedlen, at køberen med sin underskrift accepterer dem særskilt.</p>' +
      (onSelfFill ? '<p class="small" style="margin:0 0 10px">Er det en anden, der køber (fx ægtefællen)? <button type="button" class="btn small" id="nss-self">Lad køberen udfylde selv</button></p>' : '') +
      '<div class="errtxt" id="nss-err"></div>' +
      '<div class="actions"><button type="button" class="btn" data-close>Fortryd</button><button type="button" class="btn primary" id="nss-go">Send til ' + esc(buyer.split(' ')[0] || 'køber') + '</button></div>';
    BA.modal('Slutseddel til digital underskrift', html, function (box, close) {
      var err = $('#nss-err', box), go = $('#nss-go', box), shut = $('[data-close]', box);
      var self = $('#nss-self', box);
      function lock(on) { busy = on; go.disabled = on; shut.disabled = on; if (self) self.disabled = on; }
      shut.onclick = function () { if (!busy) close(); };
      if (self) self.onclick = function () { if (busy) return; close(); onSelfFill(); };
      go.onclick = function () {
        if (busy) return;
        if (!BA.S.online) { err.textContent = 'Kræver internet. Prøv igen, når du er online.'; return; }
        var pkey = 'slut:' + car.id, pend = nsPending(pkey);
        var opId = pend && pend.sig === sig ? pend.opId : U.uid();
        lock(true); err.textContent = ''; go.textContent = 'Sender …';
        BA.api.call('sendSlutseddel', { carId: car.id, opId: opId, vals: vals }, { timeout: 60000 }).then(function () {
          nsPending(pkey, null);
          lock(false); close();
          if (onDone) onDone();
          BA.toast('Slutsedlen er sendt til ' + buyer + ' ✓ Du får selv en mail, når det er din tur til at skrive under.', { long: true });
        }, function (e) {
          var code = e && e.code;
          if ((code === 'USER' || code === 'INPUT') && !(pend && pend.sig === sig)) nsPending(pkey, null);   // et tidligere uvist tryk med samme id: behold id'et (ny nøgle kunne sende to gange)
          else nsPending(pkey, { opId: opId, sig: sig, at: Date.now() });
          lock(false); go.textContent = 'Prøv igen';
          err.textContent = (e && e.message) || 'Det gik ikke. Prøv igen.';
        });
      };
    }, { sticky: true });
  }

  // Køberen udfylder selv: linket sendes til den, Oliver har talt med. De skriver KØBERENS oplysninger (køberen kan være en anden, fx ægtefællen).
  // Når formularen er udfyldt, laver serveren slutsedlen og sender den til underskrift af sig selv (Nextsign giver besked straks; 5-minutters-tjekket er reserve).
  function openNsInfo(car, vals, onDone) {
    var busy = false;
    var phone = String(vals.buyerPhone || car.buyerPhone || '');
    var html = '<ol class="small" style="margin:0 0 10px;padding-left:18px"><li>Linket sendes til den, du har talt med.</li>' +
      '<li>De skriver <b>køberens</b> navn, adresse, telefon og mail. Køberen kan godt være en anden, fx ægtefællen.</li>' +
      '<li>Når det er udfyldt, laver Bilarkiv slutsedlen og sender den selv til <b>køberens mail</b> (den, der skrives i formularen). Køberen skriver under med MitID. Det sker normalt efter få sekunder.</li>' +
      '<li>Derefter får du en mail og skriver under med fingeren. Den underskrevne slutseddel kommer selv ind på bilen under Papirer. Går noget galt, får du en to-do.</li></ol>' +
      '<p class="muted small" style="margin:0 0 10px">Bil, pris, fejl og aftaler er dem, du har skrevet på slutsedlen. Koster 0,5 kredit, når formularen er udfyldt, og derefter 1 kredit, når køberen skriver under, og 0,5, når du gør.</p>' +
      '<div class="field"><label for="nsi-name">Navn på den, der skal have linket</label><input id="nsi-name" maxlength="200" autocomplete="off" value="' + esc(vals.buyerName || car.buyer || '') + '"></div>' +
      '<div class="field"><label for="nsi-ch">Send linket med</label><select id="nsi-ch"><option value="email">Mail</option><option value="sms"' + (phone && !vals.buyerEmail ? ' selected' : '') + '>Sms</option></select></div>' +
      '<div class="field" id="nsi-mail-f"' + (phone && !vals.buyerEmail ? ' hidden' : '') + '><label for="nsi-mail">Mail</label><input id="nsi-mail" inputmode="email" autocapitalize="off" maxlength="200" autocomplete="off" value="' + esc(vals.buyerEmail || '') + '"></div>' +
      '<div class="field" id="nsi-tel-f"' + (phone && !vals.buyerEmail ? '' : ' hidden') + '><label for="nsi-tel">Mobilnummer</label><input id="nsi-tel" inputmode="tel" maxlength="20" autocomplete="off" value="' + esc(phone) + '"></div>' +
      '<div class="errtxt" id="nsi-err"></div>' +
      '<div class="actions"><button type="button" class="btn" data-close>Fortryd</button><button type="button" class="btn primary" id="nsi-go">Send linket</button></div>';
    BA.modal('Køberen udfylder selv', html, function (box, close) {
      var ch = $('#nsi-ch', box), err = $('#nsi-err', box), go = $('#nsi-go', box), shut = $('[data-close]', box);
      var fields = [$('#nsi-name', box), ch, $('#nsi-mail', box), $('#nsi-tel', box)];
      function showCh() { var sms = ch.value === 'sms'; $('#nsi-mail-f', box).hidden = sms; $('#nsi-tel-f', box).hidden = !sms; }
      function lock(on) { busy = on; go.disabled = on; shut.disabled = on; fields.forEach(function (f) { f.disabled = on; }); }
      ch.onchange = showCh;
      shut.onclick = function () { if (!busy) close(); };
      go.onclick = function () {
        if (busy) return;
        var name = $('#nsi-name', box).value.trim(), sms = ch.value === 'sms';
        var mail = $('#nsi-mail', box).value.trim().toLowerCase(), tel = nsPhone($('#nsi-tel', box).value);
        if (!name) { err.textContent = 'Skriv navnet på den, der skal have linket.'; return; }
        if (sms ? !tel : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) { err.textContent = sms ? 'Skriv et gyldigt mobilnummer (8 cifre, evt. med +45).' : 'Skriv en gyldig mail.'; return; }
        if (!BA.S.online) { err.textContent = 'Kræver internet. Prøv igen, når du er online.'; return; }
        var sig = ['info', name, sms ? 'sms' : 'email', sms ? tel : mail, String(vals.price || ''), String(vals.faults || '').length, String(vals.reg || car.reg || ''), String(vals.model || car.model || '')].join('|');
        var pkey = 'slutinfo:' + car.id, pend = nsPending(pkey);
        var opId = pend && pend.sig === sig ? pend.opId : U.uid();
        lock(true); err.textContent = ''; go.textContent = 'Sender …';
        BA.api.call('sendSlutInfo', { carId: car.id, opId: opId, vals: vals, name: name, channel: sms ? 'sms' : 'email', email: sms ? '' : mail, phone: sms ? tel : '' }, { timeout: 45000 }).then(function () {
          nsPending(pkey, null);
          lock(false); close();
          if (onDone) onDone();
          BA.toast('Linket er sendt til ' + name + ' ✓ Slutsedlen sendes af sig selv til køberen, når oplysningerne er udfyldt.', { long: true });
        }, function (e) {
          var code = e && e.code;
          if ((code === 'USER' || code === 'INPUT') && !(pend && pend.sig === sig)) nsPending(pkey, null);   // et tidligere uvist tryk med samme id: behold id'et (ny nøgle kunne sende to gange)
          else nsPending(pkey, { opId: opId, sig: sig, at: Date.now() });
          lock(false); go.textContent = 'Prøv igen';
          err.textContent = (e && e.message) || 'Det gik ikke. Prøv igen.';
        });
      };
    }, { sticky: true });
  }

  // ---------------------------------------------------------------------------
  // Udskrift: åbner dokumentet i et nyt vindue og udskriver dér (på iPhone udskriver en iframe ofte hele appsiden)
  // ---------------------------------------------------------------------------
  // PÅ MOBIL (telefon/installeret app) virker et tomt vindue + document.write ikke: vinduet bliver blokeret, er tomt, eller print() sker i et vindue uden dokument.
  // Derfor udskrives dokumentet dér direkte fra selve appsiden: det lægges i et skjult "skygge-element" (egne typografier, så appens CSS ikke ændrer det),
  // og @media print skjuler resten af appen. Skrivebord bruger stadig det nye vindue herunder.
  function touchDevice() {
    try { return window.matchMedia('(pointer: coarse)').matches || window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; }
  }
  var printClean = null;
  function removePrint() {
    if (printClean) { try { printClean(); } catch (e) { /* ingen */ } printClean = null; }
  }
  function printInPage(html) {
    var css = (/<style[^>]*>([\s\S]*?)<\/style>/i.exec(html) || [])[1] || '';
    var body = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html) || [])[1];
    if (!body || !document.body.attachShadow) return false;
    removePrint();
    var st = document.createElement('style');
    st.textContent = '@media screen{#ba-print{display:none!important}}@media print{body.ba-printing{background:#fff!important}body.ba-printing>*:not(#ba-print){display:none!important}#ba-print{display:block!important;margin:0;padding:0}}';
    var host = document.createElement('div');
    host.id = 'ba-print';
    var root = host.attachShadow({ mode: 'open' });
    var inner = document.createElement('style');
    inner.textContent = css.replace(/(^|\})\s*body\s*\{/g, '$1:host{');   // dokumentets body-regel gælder for skygge-elementet
    var wrap = document.createElement('div');
    wrap.innerHTML = body;
    root.appendChild(inner); root.appendChild(wrap);
    document.head.appendChild(st);
    document.body.appendChild(host);
    document.body.classList.add('ba-printing');
    var timer = 0;
    printClean = function () {
      clearTimeout(timer); window.removeEventListener('afterprint', onAfter);
      document.body.classList.remove('ba-printing');
      if (host.parentNode) host.parentNode.removeChild(host);
      if (st.parentNode) st.parentNode.removeChild(st);
    };
    function onAfter() { setTimeout(removePrint, 400); }
    window.addEventListener('afterprint', onAfter);
    timer = setTimeout(removePrint, 10 * 60000);   // sikkerhedsnet (iPhone melder ikke altid, at udskriften er færdig)
    setTimeout(function () {
      try { window.print(); } catch (e) { removePrint(); BA.toast('Kunne ikke udskrive. Brug “Gem som PDF på bilen” i stedet.', { long: true }); }
    }, 350);
    return true;
  }

  /** En app lagt på iPhonens hjemmeskærm kan ikke starte udskrift (window.print gør ingenting dér). Der går udskrift via en PDF og Del-arket. */
  function iosApp() { try { return window.navigator.standalone === true; } catch (e) { return false; } }

  /**
   * PDF'en laves af serveren (gennem køen) og lægges under Papirer. Når den er klar, vises en Udskriv-knap, der åbner Del-arket (Udskriv / Gem i Filer).
   * Filen hentes FØR knappen kan trykkes, fordi iPhone kun åbner Del-arket direkte ud fra et tryk (ikke efter ventetid).
   */
  function pdfReadyDialog(car, id, label) {
    var html = '<p class="muted" id="pr-msg" style="margin:0 0 12px">PDF’en laves … det tager et øjeblik.</p>' +
      '<div class="actions"><button type="button" class="btn" data-close>Luk</button><button type="button" class="btn primary" id="pr-go" disabled>🖨️ Udskriv</button></div>' +
      '<p class="muted small" style="margin:10px 0 0">Vælg Udskriv i arket, der kommer frem. PDF’en ligger også under Papirer på bilen.</p>';
    BA.modal(label + ' – udskrift', html, function (box, close) {
      var msg = $('#pr-msg', box), go = $('#pr-go', box), blobFile = null, fetching = false, timer = 0;
      function findItem() { return itemsOf(car, 'fil').filter(function (i) { return i.id === id; })[0] || null; }
      function sync() {
        if (!box.isConnected) { clearInterval(timer); return; }
        if (blobFile) return;
        var it = findItem();
        if (it) {
          if (fetching) return;
          fetching = true; msg.textContent = 'PDF’en er lavet – henter den …';
          BA.img.file(it.id).then(function (f) { blobFile = f; msg.textContent = 'PDF’en er klar ✓ Tryk Udskriv.'; go.disabled = false; clearInterval(timer); },
            function (er) { fetching = false; msg.textContent = 'Kunne ikke hente PDF’en: ' + (er && er.message ? er.message : 'prøv igen') + ' Åbn den under Papirer i stedet.'; });
          return;
        }
        var failed = (BA.store.pendingDocs ? BA.store.pendingDocs(car.id) : []).some(function (p) { return p.id === id && p.state === 'failed'; });
        if (failed) { msg.textContent = 'PDF’en kunne ikke laves lige nu (se Mere → Kunne ikke gemmes). Prøv igen om lidt.'; clearInterval(timer); }
      }
      BA.on('data', function () { sync(); });
      timer = setInterval(sync, 2000);
      go.onclick = function () { if (blobFile) BA.showPdf(blobFile.blob, blobFile.name, true); };
      $('[data-close]', box).onclick = function () { clearInterval(timer); close(); };
      sync();
    }, { noFocus: true });
  }

  BA.docsPrint = function (html) {
    if (iosApp()) { BA.toast('iPhone kan ikke udskrive direkte herfra. Tryk Gem – så ligger PDF’en under Papirer, og du kan udskrive den derfra.', { long: true }); return false; }
    if (touchDevice() && printInPage(html)) return true;
    var win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }
    if (!win) { BA.toast('Kunne ikke åbne udskrift (pop-up blev stoppet). Tillad pop-ups, eller brug “Gem som PDF på bilen”.', { long: true }); return false; }
    try {
      win.document.open(); win.document.write(html); win.document.close();
      setTimeout(function () { try { win.focus(); win.print(); } catch (e) { BA.toast('Kunne ikke udskrive. Brug “Gem som PDF på bilen” i stedet.', { long: true }); } }, 400);
      return true;
    } catch (e2) {
      try { win.close(); } catch (e3) { /* ingen */ }
      BA.toast('Kunne ikke udskrive. Brug “Gem som PDF på bilen” i stedet.', { long: true });
      return false;
    }
  };

  // ---------------------------------------------------------------------------
  // Kladder (dokumenter, annoncer, byttebil) ligger kun i telefonen og slettes efter 14 dage og ved Log ud (kundeoplysninger og underskrifter)
  // ---------------------------------------------------------------------------
  var DRAFT_MAX_AGE = 14 * 86400000;
  function draftKeys() {
    var out = [];
    try { var ls = window.localStorage; for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (/^ba\.(doc|ad)\./.test(k) || k === 'ba.bytte') out.push(k); } } catch (e) { /* ingen lagring */ }
    return out;
  }
  /**
   * Sletter kladder, der er ældre end 14 dage. Kaldes ved start.
   * En kladde UDEN tidspunkt (fra før tidspunkterne kom til) slettes ikke med det samme: den får tidspunktet "nu" og slettes først efter 14 dage. Ødelagte kladder slettes.
   */
  BA.cleanDrafts = function () {
    draftKeys().forEach(function (k) {
      var o = null;
      try { o = JSON.parse(U.safeStore.get(k) || 'null'); } catch (e) { o = null; }
      if (!o || typeof o !== 'object' || Array.isArray(o)) { U.safeStore.del(k); return; }
      var field = k === 'ba.bytte' ? 'savedAt' : 't', t = +(o.t || o.savedAt) || 0;
      if (!t) { o[field] = Date.now(); U.safeStore.set(k, JSON.stringify(o)); return; }
      if (Date.now() - t > DRAFT_MAX_AGE) U.safeStore.del(k);
    });
  };
  /** Sletter alle kladder (ved Log ud). */
  BA.clearDrafts = function () { draftKeys().forEach(function (k) { U.safeStore.del(k); }); };

  // ---------------------------------------------------------------------------
  // Dokumentdialog: formular + udkast + udskriv + gem som PDF
  // ---------------------------------------------------------------------------
  function fieldHtml(f, vals) {
    var k = f[0], label = f[1], type = f[2] || 'text', span = f[3] === 2 || type === 'area';
    var id = 'dv-' + k, v = vals[k] == null ? '' : vals[k], inner;
    if (type === 'vat') inner = '<select id="' + id + '" data-dv="' + k + '">' + BA.options(Object.keys(D().VAT_OPT).map(function (a) { return { value: a, label: D().VAT_OPT[a] }; }), v) + '</select>';
    else if (type === 'area') inner = '<textarea id="' + id + '" data-dv="' + k + '" rows="3" maxlength="1500">' + esc(v) + '</textarea>';
    else if (type === 'date') inner = '<input type="date" id="' + id + '" data-dv="' + k + '" value="' + esc(v) + '">';
    else inner = '<input id="' + id + '" data-dv="' + k + '" value="' + esc(v) + '" maxlength="200" autocomplete="off">';
    return '<div class="field' + (span ? ' wide' : '') + '"><label for="' + id + '">' + esc(label) + '</label>' + inner + '</div>';
  }

  function scalePreview(box) {
    var wrap = $('.docframe-wrap', box), fr = $('.docframe', box);
    if (!wrap || !fr || !wrap.clientWidth) return;
    var k = wrap.clientWidth / 794, h = 1123;
    try { h = Math.max(1123, fr.contentDocument.documentElement.scrollHeight); } catch (e) { /* standard */ }
    fr.style.height = h + 'px';
    fr.style.transform = 'scale(' + k + ')';
    wrap.style.height = Math.ceil(h * k) + 'px';
  }

  function openDoc(car, kind) {
    var spec = D().SPECS[kind];
    if (!spec || kind === 'bytte') return;
    // Formidling: forkerte papirer er spærret, og de rigtige kræver, at aftalen er på plads (serveren tjekker det samme igen)
    var block = BA.todo.brokerDocBlock(kind, car, itemsOf(car));
    if (block) { BA.toast(block, { long: true }); return; }
    var broker = BA.docs.isBrokerKind(kind);
    var key = 'ba.doc.' + car.id + '.' + kind;
    var saved = null;
    try { saved = JSON.parse(U.safeStore.get(key) || 'null'); } catch (e) { saved = null; }
    var closer = null;
    var prev = kind === 'kore' ? null : lastMade(car, kind);
    // Bilens egne felter (reg.nr., model, km, pris, datoer …) hentes ALTID fra bilen nu: et gammelt dokument eller en gammel kladde må ikke overskrive dem (bilen er sandheden).
    var base = D().defaults(kind, car, BA.S.settings, itemsOf(car), U.today());
    var vals = D().mergeRemembered(base, prev ? prev.v : {}, saved && typeof saved === 'object' ? saved : null);
    var carSnap = {}; D().CAR_KEYS.forEach(function (k) { if (k in base) carSnap[k] = base[k]; });
    var form = spec.groups.map(function (g) { return '<div class="docgrp"><h4>' + esc(g[0]) + '</h4><div class="grid2">' + g[1].map(function (f) { return fieldHtml(f, vals); }).join('') + '</div></div>'; }).join('');
    var hint = broker ? 'Ejerens oplysninger, mindstepris, salær og gæld hentes fra bilen (ret dem under “Formidling”). Udskriv, få underskrifter, og tag et billede af det underskrevne ind under Papirer.'
      : kind === 'kore' ?'Førerens navn, adresse, kørekort og klokkeslæt står som tomme linjer og udfyldes i hånden. Side 2 er tro- og loveerklæringen om vanvidskørsel.'
      : kind === 'fuld' ? 'Køberens navn, CPR-/CVR-nr. og adresse står som tomme linjer og udfyldes i hånden (CPR-nummer gemmes aldrig i appen).'
      : 'Det, du ikke udfylder, står som tomme linjer til at skrive i hånden. Dokumentet bliver også liggende som PDF på bilen under Papirer.';
    var html = '<div class="docdlg"><div class="docform">' + form + '<p class="muted small" style="margin:0">' + esc(hint) + '</p>' +
      (prev ? '<div class="field" style="margin-top:12px"><label for="dv-mode">Der findes allerede en ' + esc(spec.label.toLowerCase()) + ' (' + esc(prev.fil.name) + ')</label><select id="dv-mode"><option value="new">Gem som ny version (behold den gamle)</option><option value="replace">Erstat den gamle</option></select></div>' : '') +
      '<div class="errtxt" id="dv-err"></div></div><div class="docprev"><div class="docframe-wrap"><iframe class="docframe" title="Udkast" tabindex="-1" sandbox="allow-same-origin allow-modals"></iframe></div></div></div>' +
      '<div class="actions"><button type="button" class="btn" data-close>Luk</button><button type="button" class="btn" data-print>Udskriv</button>' +
      (kind === 'slut' ? '<button type="button" class="btn" data-ns>📨 Send til digital underskrift</button>' : '') +
      '<button type="button" class="btn primary" data-save>Gem som PDF på bilen</button></div>';
    BA.modal(spec.label + ' – ' + (car.model || 'bil'), html, function (box, close, api) {
      api.el.querySelector('.modal').classList.add('wide');
      var fr = $('.docframe', box), tm = 0, saveTm = 0, finished = false;
      function readAll() { U.$$('[data-dv]', box).forEach(function (el) { vals[el.getAttribute('data-dv')] = el.value; }); }
      function draw() { fr.onload = function () { scalePreview(box); }; fr.srcdoc = D().html(kind, vals); setTimeout(function () { scalePreview(box); }, 60); }
      function saveDraft() { if (finished) return; readAll(); U.safeStore.set(key, JSON.stringify({ v: vals, c: carSnap, t: Date.now() })); }
      box.addEventListener('input', function (e) {
        if (!e.target.matches || !e.target.matches('[data-dv]')) return;
        clearTimeout(tm); tm = setTimeout(function () { readAll(); draw(); }, 300);
        clearTimeout(saveTm); saveTm = setTimeout(saveDraft, 500);
      });
      box.addEventListener('change', function (e) { if (e.target.matches && e.target.matches('[data-dv]')) { saveDraft(); readAll(); draw(); } });
      window.addEventListener('resize', onResize);
      function onResize() { if (!box.isConnected) { window.removeEventListener('resize', onResize); return; } scalePreview(box); }
      $('[data-close]', box).onclick = function () { saveDraft(); close(); };
      // Formidling: det, der mangler eller ikke må stå, stoppes her – både ved udskrift og gem
      function brokerStop() {
        if (!broker) return false;
        var err = $('#dv-err', box), now = BA.store.car(car.id) || car;
        var msg = D().brokerProblem(kind, vals) || BA.todo.brokerDocBlock(kind, now, itemsOf(now), kind === 'fslut' ? D().pnum(vals.price) : undefined);
        err.textContent = msg;
        return !!msg;
      }
      // Gem som PDF på bilen. printAfter (iPhone-app): vis bagefter et vindue med en Udskriv-knap, når PDF'en er klar.
      function savePdf(printAfter) {
        readAll();
        var c = D().clean(kind, vals), err = $('#dv-err', box);
        if (c.error) { err.textContent = c.error; return; }
        if (brokerStop()) return;
        err.textContent = '';
        var modeEl = $('#dv-mode', box), replaceId = prev && modeEl && modeEl.value === 'replace' ? prev.fil.id : '';
        var newId = BA.store.makeDocument(car.id, kind, c.vals, replaceId);
        finished = true; clearTimeout(tm); clearTimeout(saveTm);   // en ventende kladde-gem må ikke komme efter oprydningen
        U.safeStore.del(key);
        close();
        if (printAfter) pdfReadyDialog(car, newId, spec.label);
        else BA.toast('PDF’en laves nu. Den ligger under Papirer om et øjeblik.', { long: true });
      }
      $('[data-print]', box).onclick = function () { if (iosApp()) { savePdf(true); return; } readAll(); if (brokerStop()) return; BA.docsPrint(D().html(kind, vals)); };
      $('[data-save]', box).onclick = function () { savePdf(false); };
      var nsBtn = $('[data-ns]', box);
      if (nsBtn) nsBtn.onclick = function () {
        readAll();
        var c = D().clean(kind, vals), err = $('#dv-err', box);
        if (c.error) { err.textContent = c.error; return; }
        if (D().pnum(c.vals.price) == null) { err.textContent = 'Skriv købsprisen.'; return; }
        err.textContent = '';
        saveDraft();
        var done = function () { finished = true; clearTimeout(tm); clearTimeout(saveTm); close(); };
        // Har du købers navn og mail, kan slutsedlen sendes med det samme. Ellers (eller hvis du vælger det) udfylder køberen selv sine oplysninger.
        var hasBuyer = !!String(c.vals.buyerName || '').trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(c.vals.buyerEmail || '').trim());
        if (hasBuyer) openNsSlut(car, c.vals, done, function () { openNsInfo(car, c.vals, done); });
        else openNsInfo(car, c.vals, done);
      };
      // Lukkes dialogen på nogen måde (også Escape/tryk ved siden af): kladden gemmes, og ventende timere stoppes, så de ikke skriver en gammel kladde bagefter
      closer = function () { saveDraft(); finished = true; clearTimeout(tm); clearTimeout(saveTm); window.removeEventListener('resize', onResize); };
      draw();
    }, { noFocus: true, onClose: function () { if (closer) closer(); } });
  }

  // ---------------------------------------------------------------------------
  // Tjeklister
  // ---------------------------------------------------------------------------
  function openChecklist(car, list) {
    var def = D().LISTS[list];
    if (!def) return;
    var simple = list === 'klargoering';
    var html = '<p class="muted small" style="margin:0 0 10px">' + esc(def.hint) + '</p><div class="chkprog" id="chk-prog"></div><div class="row" style="margin-bottom:8px"><button type="button" class="btn small" data-allok>Sæt alle ubesvarede til OK</button></div>' +
      def.groups.map(function (g) {
        return '<div class="chkgrp"><h3>' + esc(g.g) + '</h3>' + g.items.map(function (it) {
          return '<div class="chkrow" data-k="' + it.k + '"><div class="chkt">' + esc(it.t) + (it.opt ? ' <span class="muted small">(valgfri)</span>' : '') + '</div>' +
            '<div class="chkbtns" role="group" aria-label="' + esc(it.t) + '"><button type="button" class="st ok" data-st="ok" aria-pressed="false">OK</button>' +
            (simple ? '' : '<button type="button" class="st fejl" data-st="fejl" aria-pressed="false">Fejl</button><button type="button" class="st ikke" data-st="ikke" aria-pressed="false">Ikke relevant</button>') + '</div>' +
            (simple ? '' : '<div class="chkfind" hidden><input class="chknote" maxlength="400" placeholder="Hvad er fejlen? (valgfri note)" aria-label="Note"><div class="row"><button type="button" class="btn small" data-mk="fejl">Gør til fejl/mangel</button><button type="button" class="btn small" data-mk="opgave">Gør til opgave</button><span class="muted small chkmsg"></span></div></div>') + '</div>';
        }).join('') + '</div>';
      }).join('') + '<div class="actions"><button type="button" class="btn primary" data-close>Færdig</button></div>';
    BA.modal(def.title + ' – ' + (car.model || 'bil'), html, function (box, close, api) {
      api.el.querySelector('.modal').classList.add('wide');
      var rows = {}; U.$$('.chkrow', box).forEach(function (r) { rows[r.getAttribute('data-k')] = r; });
      function sync() {
        var p = D().progress(list, BA.S.items, car.id);
        $('#chk-prog', box).innerHTML = '<b>' + p.done + ' af ' + p.total + '</b> besvaret' + (p.fejl ? ' · <span class="neg">' + p.fejl + ' fejl</span>' : '');
        Object.keys(rows).forEach(function (k) {
          var it = p.byKey[k], st = it ? it.state : '', row = rows[k];
          U.$$('.st', row).forEach(function (b) { var on = b.getAttribute('data-st') === st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
          var find = $('.chkfind', row);
          if (find) {
            find.hidden = st !== 'fejl';
            var inp = $('.chknote', row); if (inp && document.activeElement !== inp && it && inp.value !== (it.note || '')) inp.value = it.note || '';
            var label = labelOf(k), curNote = inp ? inp.value.trim() : ((it && it.note) || ''), txt = label + (curNote ? ': ' + curNote : '');
            var has = itemsOf(car, 'fejl').some(function (f) { return String(f.text).indexOf(label) === 0; });   // samme regel som låsen: teksten begynder med punktets tekst
            var hasTask = itemsOf(car, 'opgave').some(function (o) { return String(o.text).indexOf(label) === 0; });
            $('.chkmsg', row).textContent = (has ? 'Ligger under Fejl og mangler ✓' : '') + (has && hasTask ? ' · ' : '') + (hasTask ? 'Opgave oprettet ✓' : '');
            // et fund kan kun gøres til fejl/opgave én gang (ellers får bilen dubletter)
            $('[data-mk="fejl"]', row).disabled = has; $('[data-mk="opgave"]', row).disabled = hasTask;
          }
          row.classList.toggle('done', st === 'ok' || st === 'ikke');
          row.classList.toggle('bad', st === 'fejl');
        });
      }
      function labelOf(k) { var all = D().listItems(list), m = all.filter(function (i) { return i.k === k; })[0]; return m ? m.t : k; }
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-st]');
        if (b) {
          var row = b.closest('.chkrow'), k = row.getAttribute('data-k'), want = b.getAttribute('data-st');
          var cur = (D().progress(list, BA.S.items, car.id).byKey[k] || {}).state || '';
          BA.store.setTjek(car.id, list, k, cur === want ? '' : want);
          return;
        }
        var mk = e.target.closest('[data-mk]');
        if (mk) {
          var row2 = mk.closest('.chkrow'), k2 = row2.getAttribute('data-k'), note = $('.chknote', row2).value.trim();
          var text = labelOf(k2) + (note ? ': ' + note : '');
          if (mk.disabled) return;
          if (mk.getAttribute('data-mk') === 'fejl') { BA.store.addItem(car.id, 'fejl', { text: text.slice(0, 300) }); BA.toast('Lagt under Fejl og mangler. Tilføj foto dér (📷).', { long: true }); }
          else { BA.store.addItem(car.id, 'opgave', { text: text.slice(0, 200) }); BA.toast('Opgaven er oprettet på bilen.'); }
          if (note) BA.store.setTjek(car.id, list, k2, 'fejl', note);
        }
      });
      box.addEventListener('change', function (e) {
        var inp = e.target.closest ? e.target.closest('.chknote') : null;
        if (!inp) return;
        var row = inp.closest('.chkrow'), k = row.getAttribute('data-k');
        BA.store.setTjek(car.id, list, k, 'fejl', inp.value.trim());
      });
      $('[data-close]', box).onclick = function () { close(); };
      // Hurtigt: alt, der ikke er besvaret endnu (undtagen valgfrie punkter), sættes til OK. Allerede besvarede punkter (fejl m.m.) røres ikke.
      $('[data-allok]', box).onclick = function () {
        var p = D().progress(list, BA.S.items, car.id);
        var todo = D().listItems(list).filter(function (i) { return !i.opt && !(p.byKey[i.k] && D().STATES.indexOf(p.byKey[i.k].state) >= 0); });
        if (!todo.length) { BA.toast('Alle punkter er allerede besvaret.'); return; }
        BA.confirm('Sæt til OK', 'Sæt de ' + todo.length + ' ubesvarede punkter til OK? Det, du allerede har svaret (fx fejl), bliver stående.', 'Ja, sæt til OK', false).then(function (yes) {
          if (!yes) return;
          todo.forEach(function (i) { BA.store.setTjek(car.id, list, i.k, 'ok'); });
        });
      };
      var off = function () { if (!box.isConnected) { BA.off && BA.off('data', onData); return; } onData(); };
      function onData() { if (box.isConnected) sync(); }
      BA.on('data', off);
      sync();
    }, { noFocus: true });
  }

  // ---------------------------------------------------------------------------
  // Annoncetekst
  // ---------------------------------------------------------------------------
  // Annoncetekst, version 2 (2/12-26): ren tekst til Bilinfo + Facebook/TikTok-udgave, "Spørg Oliver" og kontrol før kopiering.
  // Reglerne og kontrollen ligger i ad.js (BA.ad). Kladden gemmes kun i telefonen/pc'en (ba.ad.<bil-id>).
  var AD_TXT = [['navn', 'Mærke og model'], ['motor', 'Motor (fx 1,0 MPI)'], ['variant', 'Udstyrsvariant'], ['hk', 'Hk'], ['doere', 'Døre'], ['karrosseri', 'Karrosseri (fx stationcar)'], ['saeder', 'Sæder (kun hvis 6 eller flere)'], ['braendstof', 'Brændstof'], ['km', 'Km'],
    ['forstereg', '1. indregistrering (MM/ÅÅÅÅ)'], ['prodaar', 'Produktionsår (ÅÅÅÅ, fra DMR)'], ['farve', 'Farve'], ['ejere', 'Antal ejere'], ['synet', 'Næste syn (MM/ÅÅÅÅ)'],
    ['noegler', 'Antal nøgler'], ['remkm', 'Tandrem: ved km/dato'], ['daek', 'Dæk (fx sommerdæk 5 mm)']];
  var AD_SEL = [
    ['gear', 'Gear', [['', 'Ikke valgt'], ['Manuel', 'Manuel'], ['Automatisk', 'Automatisk']]],
    ['rem', 'Kæde/tandrem', [['', 'Ikke valgt'], ['kaede', 'Motor med kæde'], ['remskiftet', 'Tandrem er skiftet'], ['ikkeskiftet', 'Tandrem ikke skiftet'], ['ukendt', 'Ved ikke (nævnes ikke)']]],
    ['service', 'Service', [['', 'Ikke valgt'], ['fuld', 'Fuld servicehistorik'], ['delvis', 'Delvis servicehistorik'], ['ingen', 'Ingen servicehistorik'], ['ukendt', 'Ved ikke (nævnes ikke)']]]];
  var AD_CHK = [['engros', 'Engros (status "Kun engros (E)" i AutoDesktop): sælges kun til CVR'], ['dokRoegfri', 'Røgfri (dokumenteret)'], ['dokNysynet', 'Nysynet (dokumenteret)'],
    ['dokIngenSkader', 'Ingen skader (AutoProff-rapporten viser det)'], ['dokVelholdt', 'Velholdt (dokumenteret)']];
  var AD_AREA = [['kort', 'Kort fortalt: dine egne linjer (bilens reelle forskel først, én pr. linje)'], ['udstyr', 'Udstyr (én pr. linje; de 10 vigtigste kommer med)'],
    ['fejl', 'Kendte fejl og brugsspor (fra AutoProff og din gennemgang, én pr. linje)'], ['hvem', 'Hvem passer den til (kun hvis data viser det, ellers tomt)'], ['bekraeftet', 'Bekræftet udstyr (skrives af knappen "Bekræft")']];
  // Det, du selv har skrevet, bliver stående, når teksten fra AutoDesktop læses igen
  var AD_EGNE = ['prodaar', 'ejere', 'noegler', 'remkm', 'daek', 'gear', 'rem', 'service', 'kort', 'hvem', 'bekraeftet', 'dokRoegfri', 'dokNysynet', 'dokIngenSkader', 'dokVelholdt', 'farve', 'hk', 'doere', 'motor', 'karrosseri', 'saeder'];
  function openAd(car) {
    var key = 'ba.ad.' + car.id, saved = null;
    try { saved = JSON.parse(U.safeStore.get(key) || 'null'); } catch (e) { saved = null; }
    var closer2 = null, mode = (saved && saved.mode) || 'bilinfo';
    var raw = saved && typeof saved.raw === 'string' ? saved.raw : '';
    var f = saved && saved.f && saved.f.v === BA.ad.V ? saved.f : BA.ad.prefill(car, itemsOf(car), raw);
    var isFm = BA.todo.isBroker(car.channel);
    f.formidling = isFm;
    f.maxTegn = U.safeStore.get('ba.ad.max') || '';
    function field(k, label) { return '<div class="field"><label for="ad-' + k + '">' + esc(label) + '</label><input id="ad-' + k + '" data-ad="' + k + '" value="' + esc(f[k] || '') + '" autocomplete="off"></div>'; }
    var html = (isFm ? '<div class="banner warn">Formidling: linjen om formidlingssalg skal blive stående, og prisen skal være hele den pris, køber skal betale. Skriv ikke garanti eller “som beset”. Husk det samme i AutoDesktop, Bilinfo og på h-auto.dk.</div>' : '') +
      '<div id="ad-ask"></div>' +
      '<div class="field"><label for="ad-raw">1. Indsæt teksten fra AutoDesktop (valgfrit)</label><textarea id="ad-raw" rows="3" placeholder="Kopiér beskrivelsen fra AutoDesktop og indsæt den her …">' + esc(raw) + '</textarea>' +
      '<button type="button" class="btn small" id="ad-read" style="margin-top:6px">Læs teksten</button></div>' +
      '<div class="field"><label for="ad-out">2. Færdig annoncetekst</label>' +
      '<div class="btnrow" role="group" aria-label="Hvilken udgave" style="margin-bottom:6px"><button type="button" class="btn small" data-mode="bilinfo">Bilinfo (Bilbasen, DBA, Biltorvet)</button><button type="button" class="btn small" data-mode="social">Facebook/TikTok</button></div>' +
      '<textarea id="ad-out" rows="14" spellcheck="false"></textarea><div class="muted small" id="ad-count" style="margin-top:4px"></div></div>' +
      '<div id="ad-check" aria-live="polite"></div>' +
      '<div class="actions" style="margin-top:0"><button type="button" class="btn primary" id="ad-copy">Kopiér annoncetekst</button></div>' +
      '<p class="muted small" style="margin:6px 0 10px">Du kan rette direkte i teksten, og kontrollen kører med det samme. Men teksten laves forfra, hvis du ændrer felterne herunder.</p>' +
      '<details open><summary class="muted small" style="cursor:pointer">3. Bilens oplysninger (kun det, der står her, kommer i annoncen)</summary><div class="grid2" style="margin-top:8px">' +
      AD_TXT.map(function (a) { return field(a[0], a[1]); }).join('') +
      AD_SEL.map(function (s) { return '<div class="field"><label for="ad-' + s[0] + '">' + esc(s[1]) + '</label><select id="ad-' + s[0] + '" data-ad="' + s[0] + '">' + BA.options(s[2].map(function (o) { return { value: o[0], label: o[1] }; }), f[s[0]] || '') + '</select></div>'; }).join('') +
      '</div>' + AD_CHK.map(function (c) { return '<label class="check"><input type="checkbox" id="ad-' + c[0] + '" data-ad="' + c[0] + '"' + (f[c[0]] ? ' checked' : '') + '> ' + esc(c[1]) + '</label>'; }).join('') +
      AD_AREA.map(function (a) { return '<div class="field"><label for="ad-' + a[0] + '">' + esc(a[1]) + '</label><textarea id="ad-' + a[0] + '" data-ad="' + a[0] + '" rows="' + (a[0] === 'udstyr' ? 6 : 3) + '">' + esc(f[a[0]] || '') + '</textarea></div>'; }).join('') +
      '<div class="field"><label for="ad-max">Største antal tegn i annoncen (tom = ingen grænse; gælder alle biler)</label><input id="ad-max" inputmode="numeric" value="' + esc(f.maxTegn) + '" autocomplete="off"></div>' +
      '</details><div class="actions"><button type="button" class="btn" data-close>Luk</button></div>';
    BA.modal('Annoncetekst – ' + (car.model || 'bil'), html, function (box, close, api) {
      api.el.querySelector('.modal').classList.add('wide-s');
      var out = $('#ad-out', box), tm = 0;
      function save() { U.safeStore.set(key, JSON.stringify({ raw: $('#ad-raw', box).value, f: f, mode: mode, t: Date.now() })); }
      function showAsk() {
        var a = BA.ad.ask(f);
        $('#ad-ask', box).innerHTML = a.length ? '<div class="banner warn"><b>Spørg Oliver (' + a.length + ')</b>: det mangler eller er uenigt, så annoncen gætter ikke.<ul style="margin:6px 0 0;padding-left:18px">' +
          a.map(function (q) {
            var bek = q.k.indexOf('bekraeft:') === 0;
            return '<li>' + esc(q.msg) + ' <button type="button" class="btn small" ' + (bek ? 'data-bek="' + esc(q.k.slice(9)) + '">Bekræft' : 'data-goto="' + esc(q.k) + '">Udfyld') + '</button></li>';
          }).join('') + '</ul></div>' : '<div class="banner ok">Alle oplysninger er udfyldt.</div>';
      }
      function showCheck() {
        var res = BA.ad.check(out.value, f, mode), fejl = res.filter(function (r) { return r.lvl === 'fejl'; }), adv = res.filter(function (r) { return r.lvl !== 'fejl'; });
        $('#ad-count', box).textContent = out.value.length + ' tegn' + (f.maxTegn ? ' (grænse ' + f.maxTegn + ')' : '');
        $('#ad-check', box).innerHTML = (fejl.length ? '<div class="banner bad"><b>' + fejl.length + ' fejl</b> – ret dem, før du kopierer:<ul style="margin:6px 0 0;padding-left:18px">' + fejl.map(function (r) { return '<li>' + esc(r.msg) + '</li>'; }).join('') + '</ul></div>' : '<div class="banner ok">Kontrol: ingen fejl i teksten.</div>') +
          (adv.length ? '<div class="banner warn"><b>Tjek</b>:<ul style="margin:6px 0 0;padding-left:18px">' + adv.map(function (r) { return '<li>' + esc(r.msg) + '</li>'; }).join('') + '</ul></div>' : '');
        return fejl;
      }
      function build() {
        out.value = BA.ad.build(f, mode);
        U.$$('[data-mode]', box).forEach(function (b) { var on = b.getAttribute('data-mode') === mode; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        showAsk(); showCheck();
      }
      function readFields() { U.$$('[data-ad]', box).forEach(function (el) { var k = el.getAttribute('data-ad'); f[k] = el.type === 'checkbox' ? el.checked : el.value; }); }
      function writeFields() { U.$$('[data-ad]', box).forEach(function (el) { var k = el.getAttribute('data-ad'); if (el.type === 'checkbox') el.checked = !!f[k]; else el.value = f[k] == null ? '' : f[k]; }); }
      box.addEventListener('input', function (e) {
        var t = e.target;
        if (t.id === 'ad-out') { showCheck(); return; }
        if (t.id === 'ad-max') { f.maxTegn = t.value.replace(/\D/g, ''); U.safeStore.set('ba.ad.max', f.maxTegn); showCheck(); return; }
        if (!t.matches || !t.matches('[data-ad]')) { if (t.id === 'ad-raw') { clearTimeout(tm); tm = setTimeout(save, 500); } return; }
        readFields(); build(); clearTimeout(tm); tm = setTimeout(save, 500);
      });
      box.addEventListener('change', function (e) { if (e.target.matches && e.target.matches('[data-ad]')) { readFields(); build(); save(); } });
      box.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-mode],[data-goto],[data-bek]');
        if (!b) return;
        if (b.hasAttribute('data-mode')) { mode = b.getAttribute('data-mode'); build(); save(); return; }
        if (b.hasAttribute('data-goto')) {
          var k = b.getAttribute('data-goto'), el = $('#ad-' + k, box);
          if (el) { var d = el.closest('details'); if (d) d.open = true; el.scrollIntoView({ block: 'center' }); try { el.focus(); } catch (x) { /* ingen */ } }
          return;
        }
        var navn = b.getAttribute('data-bek');
        f.bekraeftet = (f.bekraeftet ? f.bekraeftet + '\n' : '') + navn; writeFields(); build(); save();
        BA.toast('"' + navn + '" er bekræftet og kommer med i annoncen.');
      });
      $('#ad-read', box).onclick = function () {
        var rawNow = $('#ad-raw', box).value, old = f;
        f = BA.ad.prefill(car, itemsOf(car), rawNow);
        AD_EGNE.forEach(function (k) { if (old[k] && !(typeof old[k] === 'string' && !old[k].trim())) f[k] = old[k]; });
        f.formidling = isFm; f.maxTegn = old.maxTegn;
        writeFields(); build(); save();
        BA.toast(rawNow.trim() ? 'Teksten er læst. Det, du selv har skrevet, er bevaret. Tjek "Spørg Oliver".' : 'Annoncen er lavet ud fra bilens oplysninger.', { long: true });
      };
      $('#ad-copy', box).onclick = function () {
        var fejl = showCheck();
        var go = fejl.length ? BA.confirm('Teksten har fejl', 'Der er ' + fejl.length + ' fejl i teksten (se den røde liste). En forkert oplysning i annoncen kan være en mangel efter købeloven. Vil du kopiere den alligevel?', 'Kopiér alligevel', true) : Promise.resolve(true);
        go.then(function (yes) {
          if (!yes) return;
          U.copy(out.value).then(function (ok) { BA.toast(ok ? (mode === 'social' ? 'Kopieret. Indsæt den på Facebook eller TikTok.' : 'Kopieret. Indsæt den i AutoDesktop (beskrivelsen).') : 'Kunne ikke kopiere. Mærk teksten og kopiér selv.', { long: true }); });
        });
      };
      $('[data-close]', box).onclick = function () { save(); close(); };
      closer2 = function () { save(); clearTimeout(tm); };
      build();
    }, { noFocus: true, onClose: function () { if (closer2) closer2(); } });
  }

  BA.docsOpen = { doc: openDoc, checklist: openChecklist, ad: openAd, lastMade: lastMade, parseDoc: parseDoc };
})();
